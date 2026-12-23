import { QueryFailedError } from 'typeorm';
import {
  ChannelNotFoundException,
  VideoFileTooLargeException,
  VideoNotFoundException,
} from '../common/exceptions/domain.exception';
import { VideosService } from './videos.service';
import type { Queue } from 'bullmq';
import type { Repository } from 'typeorm';
import type { Category } from '../categories/entities/category.entity';
import type { Channel } from '../channels/entities/channel.entity';
import type { StorageService } from '../storage/storage.service';
import type { Video } from './entities/video.entity';

const PART_SIZE = 67_108_864;
const MAX_SIZE = 10_737_418_240;

function uniqueViolation(column: string): QueryFailedError {
  const err = new QueryFailedError('insert', [], new Error('dup'));
  Object.assign(err, {
    code: '23505',
    detail: `Key (${column})=(x) already exists.`,
  });
  return err;
}

describe('VideosService', () => {
  const videoRepo = {
    findOne: jest.fn(),
    create: jest.fn((v: Partial<Video>) => v),
    save: jest.fn((v: Partial<Video>) => Promise.resolve(v)),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const channelRepo = { findOne: jest.fn() };
  const storage = {
    createMultipartUpload: jest.fn(),
    listParts: jest.fn(),
    getPresignedUploadPartUrl: jest.fn(),
    abortMultipartUpload: jest.fn(),
    completeMultipartUpload: jest.fn(),
    getPresignedGetUrl: jest.fn(),
    headObject: jest.fn(),
    putObject: jest.fn(),
    deleteObject: jest.fn(),
  };
  const queue = { add: jest.fn() };
  const categoryRepo = { exists: jest.fn() };
  const service = new VideosService(
    videoRepo as unknown as Repository<Video>,
    channelRepo as unknown as Repository<Channel>,
    storage as unknown as StorageService,
    {
      maxSizeBytes: MAX_SIZE,
      partSizeBytes: PART_SIZE,
      urlExpirationSeconds: 3600,
      throttleLimit: 60,
      throttleTtlSeconds: 60,
    },
    queue as unknown as Queue,
    categoryRepo as unknown as Repository<Category>,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    videoRepo.create.mockImplementation((v: Partial<Video>) => v);
    videoRepo.save.mockImplementation((v: Partial<Video>) =>
      Promise.resolve(v),
    );
    channelRepo.findOne.mockResolvedValue({ id: 'ch1', user_id: 'u1' });
    storage.createMultipartUpload.mockResolvedValue('upload-1');
    storage.getPresignedUploadPartUrl.mockImplementation(
      (_k: string, _u: string, n: number) => Promise.resolve(`https://s/${n}`),
    );
  });

  describe('findOwnedVideo', () => {
    it('should return the video to its owner', async () => {
      const video = { public_id: 'abc', channel: { user_id: 'u1' } };
      videoRepo.findOne.mockResolvedValue(video);

      await expect(service.findOwnedVideo('abc', 'u1')).resolves.toBe(video);
    });

    it('should throw VIDEO_NOT_FOUND for a video of another user', async () => {
      videoRepo.findOne.mockResolvedValue({
        public_id: 'abc',
        channel: { user_id: 'u2' },
      });

      await expect(service.findOwnedVideo('abc', 'u1')).rejects.toBeInstanceOf(
        VideoNotFoundException,
      );
    });

    it('should throw VIDEO_NOT_FOUND for an unknown publicId', async () => {
      videoRepo.findOne.mockResolvedValue(null);

      await expect(service.findOwnedVideo('nope', 'u1')).rejects.toMatchObject({
        errorCode: 'VIDEO_NOT_FOUND',
        httpStatus: 404,
      });
    });
  });

  describe('draft routes', () => {
    const draft = (over: Record<string, unknown> = {}) => ({
      id: 'v1',
      public_id: 'abc',
      status: 'draft',
      size_bytes: 150_000_000,
      storage_key: 'videos/v1/original',
      upload_id: 'up1',
      channel: { user_id: 'u1' },
      ...over,
    });

    it.each(['getUploadState', 'createPartUrls', 'abortUpload'] as const)(
      '%s should hide videos of other users',
      async (method) => {
        videoRepo.findOne.mockResolvedValue(draft());

        await expect(
          service[method]('other', 'abc', { partNumbers: [1] }),
        ).rejects.toBeInstanceOf(VideoNotFoundException);
      },
    );

    it.each(['getUploadState', 'createPartUrls', 'abortUpload'] as const)(
      '%s should reject a video outside draft',
      async (method) => {
        videoRepo.findOne.mockResolvedValue(draft({ status: 'processing' }));

        await expect(
          service[method]('u1', 'abc', { partNumbers: [1] }),
        ).rejects.toMatchObject({ errorCode: 'VIDEO_UPLOAD_NOT_ACTIVE' });
      },
    );

    it('getUploadState should answer 409 when the multipart was already completed', async () => {
      storage.listParts.mockRejectedValue(
        Object.assign(new Error('x'), { name: 'NoSuchUpload' }),
      );

      await expect(service.getUploadState('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_UPLOAD_NOT_ACTIVE',
      });
    });

    it('getUploadState should return parts sorted by partNumber', async () => {
      videoRepo.findOne.mockResolvedValue(draft());
      storage.listParts.mockResolvedValue([
        { partNumber: 2, size: 5, etag: 'b' },
        { partNumber: 1, size: 9, etag: 'a' },
      ]);

      const state = await service.getUploadState('u1', 'abc');

      expect(state.uploadedParts).toEqual([
        { partNumber: 1, size: 9 },
        { partNumber: 2, size: 5 },
      ]);
      expect(state).toMatchObject({ status: 'draft', totalParts: 3 });
    });

    it('createPartUrls should reject a part above totalParts', async () => {
      videoRepo.findOne.mockResolvedValue(draft());

      await expect(
        service.createPartUrls('u1', 'abc', { partNumbers: [1, 4] }),
      ).rejects.toMatchObject({ errorCode: 'VIDEO_INVALID_PART_NUMBER' });
    });

    it('createPartUrls should sign each part and compute expiresAt', async () => {
      videoRepo.findOne.mockResolvedValue(draft());
      const before = Date.now();

      const result = await service.createPartUrls('u1', 'abc', {
        partNumbers: [1, 3],
      });

      expect(result.urls).toEqual([
        { partNumber: 1, url: 'https://s/1' },
        { partNumber: 3, url: 'https://s/3' },
      ]);
      const delta = new Date(result.expiresAt).getTime() - before;
      expect(delta).toBeGreaterThanOrEqual(3_599_000);
      expect(delta).toBeLessThanOrEqual(3_601_000);
    });

    it('abortUpload should abort the multipart and delete the row', async () => {
      videoRepo.findOne.mockResolvedValue(draft());

      await service.abortUpload('u1', 'abc');

      expect(storage.abortMultipartUpload).toHaveBeenCalledWith(
        'videos/v1/original',
        'up1',
      );
      expect(videoRepo.delete).toHaveBeenCalledWith({ id: 'v1' });
    });

    it('abortUpload should remove the custom thumbnail, ignoring storage failure', async () => {
      videoRepo.findOne.mockResolvedValue(
        draft({ custom_thumbnail_key: 'videos/v1/thumbnail-custom.png' }),
      );
      storage.deleteObject.mockRejectedValue(new Error('storage down'));

      await expect(service.abortUpload('u1', 'abc')).resolves.toBeUndefined();

      expect(storage.deleteObject).toHaveBeenCalledWith(
        'videos/v1/thumbnail-custom.png',
      );
    });

    it('abortUpload should treat NoSuchUpload as already aborted', async () => {
      videoRepo.findOne.mockResolvedValue(draft());
      storage.abortMultipartUpload.mockRejectedValue(
        Object.assign(new Error('x'), { name: 'NoSuchUpload' }),
      );

      await service.abortUpload('u1', 'abc');

      expect(videoRepo.delete).toHaveBeenCalledWith({ id: 'v1' });
    });

    it('abortUpload should keep the row when the storage fails otherwise', async () => {
      videoRepo.findOne.mockResolvedValue(draft());
      storage.abortMultipartUpload.mockRejectedValue(new Error('s3 down'));

      await expect(service.abortUpload('u1', 'abc')).rejects.toThrow('s3 down');
      expect(videoRepo.delete).not.toHaveBeenCalled();
    });
  });

  describe('read routes', () => {
    const created = new Date('2026-01-01T00:00:00Z');
    const row = (over: Record<string, unknown> = {}) => ({
      id: 'v1',
      public_id: 'abc',
      title: 'aula',
      original_filename: 'Aula "1".mp4',
      content_type: 'video/mp4',
      size_bytes: 1000,
      status: 'draft',
      error_reason: null,
      duration_seconds: null,
      width: null,
      height: null,
      video_codec: null,
      audio_codec: null,
      bit_rate: null,
      storage_key: 'videos/v1/original',
      thumbnail_key: null,
      created_at: created,
      updated_at: created,
      channel: { user_id: 'u1' },
      ...over,
    });

    beforeEach(() => {
      storage.getPresignedGetUrl.mockResolvedValue('https://s/get');
    });

    it('getVideo should map a draft with null worker fields and no thumbnail', async () => {
      videoRepo.findOne.mockResolvedValue(row());

      const dto = await service.getVideo('u1', 'abc');

      expect(dto).toMatchObject({
        publicId: 'abc',
        status: 'draft',
        sizeBytes: 1000,
        durationSeconds: null,
        thumbnail: null,
        createdAt: created.toISOString(),
      });
      expect(storage.getPresignedGetUrl).not.toHaveBeenCalled();
    });

    it('getVideo should map a ready video with a signed thumbnail', async () => {
      videoRepo.findOne.mockResolvedValue(
        row({
          status: 'ready',
          duration_seconds: 3.2,
          width: 320,
          height: 240,
          video_codec: 'h264',
          audio_codec: 'aac',
          bit_rate: 1000,
          thumbnail_key: 'videos/v1/thumbnail.jpg',
        }),
      );

      const dto = await service.getVideo('u1', 'abc');

      expect(dto).toMatchObject({
        durationSeconds: 3.2,
        width: 320,
        videoCodec: 'h264',
        audioCodec: 'aac',
        bitRate: 1000,
      });
      expect(dto.thumbnail?.url).toBe('https://s/get');
      expect(storage.getPresignedGetUrl).toHaveBeenCalledWith(
        'videos/v1/thumbnail.jpg',
        3600,
        undefined,
      );
    });

    it('getVideo should expose errorReason for an error video', async () => {
      videoRepo.findOne.mockResolvedValue(
        row({ status: 'error', error_reason: 'NO_VIDEO_STREAM' }),
      );

      await expect(service.getVideo('u1', 'abc')).resolves.toMatchObject({
        errorReason: 'NO_VIDEO_STREAM',
      });
    });

    it.each(['getVideo', 'getStreamUrl', 'getDownloadUrl'] as const)(
      '%s should hide videos of other users',
      async (method) => {
        videoRepo.findOne.mockResolvedValue(row({ status: 'ready' }));

        await expect(service[method]('other', 'abc')).rejects.toBeInstanceOf(
          VideoNotFoundException,
        );
      },
    );

    it.each(['getStreamUrl', 'getDownloadUrl'] as const)(
      '%s should reject draft, processing and error',
      async (method) => {
        for (const status of ['draft', 'processing', 'error']) {
          videoRepo.findOne.mockResolvedValue(row({ status }));

          await expect(service[method]('u1', 'abc')).rejects.toMatchObject({
            errorCode: 'VIDEO_NOT_READY',
            httpStatus: 409,
          });
        }
      },
    );

    it('getStreamUrl should sign the original object without disposition', async () => {
      videoRepo.findOne.mockResolvedValue(row({ status: 'ready' }));

      const result = await service.getStreamUrl('u1', 'abc');

      expect(result.url).toBe('https://s/get');
      expect(storage.getPresignedGetUrl).toHaveBeenCalledWith(
        'videos/v1/original',
        3600,
        undefined,
      );
    });

    it('getDownloadUrl should sign with an attachment disposition', async () => {
      videoRepo.findOne.mockResolvedValue(row({ status: 'ready' }));

      await service.getDownloadUrl('u1', 'abc');

      expect(storage.getPresignedGetUrl).toHaveBeenCalledWith(
        'videos/v1/original',
        3600,
        expect.stringContaining('attachment; filename="Aula 1.mp4"'),
      );
    });
  });

  describe('completeUpload', () => {
    const video = {
      id: 'v1',
      public_id: 'abc',
      status: 'draft',
      size_bytes: 150_000_000,
      storage_key: 'videos/v1/original',
      upload_id: 'up1',
      channel: { user_id: 'u1' },
    };
    const allParts = [
      { partNumber: 1, size: 67_108_864, etag: 'a' },
      { partNumber: 2, size: 67_108_864, etag: 'b' },
      { partNumber: 3, size: 15_782_272, etag: 'c' },
    ];

    beforeEach(() => {
      videoRepo.findOne.mockResolvedValue({ ...video });
      storage.listParts.mockResolvedValue(allParts);
      storage.completeMultipartUpload.mockResolvedValue(undefined);
      storage.headObject.mockResolvedValue({ contentLength: 150_000_000 });
      queue.add.mockResolvedValue({});
    });

    it('should complete, enqueue with a stable jobId and move to processing', async () => {
      const result = await service.completeUpload('u1', 'abc');

      expect(result).toEqual({ publicId: 'abc', status: 'processing' });
      expect(queue.add).toHaveBeenCalledWith(
        'process-video',
        { videoId: 'v1' },
        { jobId: 'process-video-v1' },
      );
      expect(videoRepo.update).toHaveBeenNthCalledWith(
        1,
        { id: 'v1' },
        { status: 'processing' },
      );
      expect(videoRepo.update).toHaveBeenNthCalledWith(
        2,
        { id: 'v1' },
        { upload_id: null },
      );
    });

    it('should mark processing before enqueueing the job', async () => {
      const order: string[] = [];
      videoRepo.update.mockImplementation(() => {
        order.push('update');
        return Promise.resolve({});
      });
      queue.add.mockImplementation(() => {
        order.push('enqueue');
        return Promise.resolve({});
      });

      await service.completeUpload('u1', 'abc');

      expect(order.slice(0, 2)).toEqual(['update', 'enqueue']);
    });

    it('should reject parts whose sizes differ from the plan even if the sum matches', async () => {
      storage.listParts.mockResolvedValue([
        { partNumber: 1, size: 1_000_000, etag: 'a' },
        { partNumber: 2, size: 133_108_864, etag: 'b' },
        { partNumber: 3, size: 15_891_136, etag: 'c' },
      ]);

      await expect(service.completeUpload('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_UPLOAD_INCOMPLETE',
      });
      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
    });

    it('should map a missing stored object to VIDEO_UPLOAD_INCOMPLETE', async () => {
      storage.headObject.mockRejectedValue(
        Object.assign(new Error('x'), { name: 'NotFound' }),
      );

      await expect(service.completeUpload('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_UPLOAD_INCOMPLETE',
      });
    });

    it('should reject when parts are missing', async () => {
      storage.listParts.mockResolvedValue(allParts.slice(0, 2));

      await expect(service.completeUpload('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_UPLOAD_INCOMPLETE',
      });
      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
    });

    it('should reject when the sum of parts differs from size_bytes', async () => {
      storage.listParts.mockResolvedValue([
        ...allParts.slice(0, 2),
        { partNumber: 3, size: 1, etag: 'c' },
      ]);

      await expect(service.completeUpload('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_UPLOAD_INCOMPLETE',
      });
    });

    it('should move to error with SIZE_MISMATCH when the object size differs', async () => {
      storage.headObject.mockResolvedValue({ contentLength: 1 });

      await expect(service.completeUpload('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_SIZE_MISMATCH',
        httpStatus: 422,
      });
      expect(videoRepo.update).toHaveBeenCalledWith(
        { id: 'v1' },
        { status: 'error', error_reason: 'SIZE_MISMATCH', upload_id: null },
      );
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('should revert to draft when the enqueue fails', async () => {
      queue.add.mockRejectedValue(new Error('redis down'));

      await expect(service.completeUpload('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_ENQUEUE_FAILED',
        httpStatus: 503,
      });
      expect(videoRepo.update).toHaveBeenLastCalledWith(
        { id: 'v1' },
        { status: 'draft' },
      );
      expect(videoRepo.update).not.toHaveBeenCalledWith(
        { id: 'v1' },
        { upload_id: null },
      );
    });

    it('should resume after NoSuchUpload using the existing object', async () => {
      storage.listParts.mockRejectedValue(
        Object.assign(new Error('x'), { name: 'NoSuchUpload' }),
      );

      const result = await service.completeUpload('u1', 'abc');

      expect(result.status).toBe('processing');
      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
      expect(storage.headObject).toHaveBeenCalled();
    });

    it('should reject a video outside draft', async () => {
      videoRepo.findOne.mockResolvedValue({ ...video, status: 'processing' });

      await expect(service.completeUpload('u1', 'abc')).rejects.toMatchObject({
        errorCode: 'VIDEO_UPLOAD_NOT_ACTIVE',
      });
    });
  });

  describe('initiateUpload', () => {
    const dto = (sizeBytes: number, filename = 'aula.final.mp4') => ({
      filename,
      contentType: 'video/mp4',
      sizeBytes,
    });

    it('should throw CHANNEL_NOT_FOUND when the user has no channel', async () => {
      channelRepo.findOne.mockResolvedValue(null);

      await expect(
        service.initiateUpload('u1', dto(10)),
      ).rejects.toBeInstanceOf(ChannelNotFoundException);
    });

    it('should throw VIDEO_FILE_TOO_LARGE above the limit', async () => {
      await expect(
        service.initiateUpload('u1', dto(MAX_SIZE + 1)),
      ).rejects.toBeInstanceOf(VideoFileTooLargeException);
      expect(videoRepo.save).not.toHaveBeenCalled();
    });

    it.each([
      [1, 1],
      [PART_SIZE, 1],
      [PART_SIZE + 1, 2],
      [150_000_000, 3],
      [MAX_SIZE, 160],
    ])('should compute totalParts for %i bytes = %i', async (size, parts) => {
      const result = await service.initiateUpload('u1', dto(size));

      expect(result.totalParts).toBe(parts);
      expect(result.partSize).toBe(PART_SIZE);
      expect(result.status).toBe('draft');
      expect(result.publicId).toMatch(/^[A-Za-z0-9_-]{11}$/);
    });

    it('should derive title and storage_key and persist the upload_id', async () => {
      await service.initiateUpload('u1', dto(10));

      const saved = videoRepo.save.mock.calls[0][0] as Video;
      expect(saved.title).toBe('aula.final');
      expect(saved.storage_key).toBe(`videos/${saved.id}/original`);
      expect(videoRepo.update).toHaveBeenCalledWith(
        { id: saved.id },
        { upload_id: 'upload-1' },
      );
    });

    it('should retry with a new public_id on collision', async () => {
      videoRepo.save
        .mockRejectedValueOnce(uniqueViolation('public_id'))
        .mockRejectedValueOnce(uniqueViolation('public_id'));

      await service.initiateUpload('u1', dto(10));

      expect(videoRepo.save).toHaveBeenCalledTimes(3);
    });

    it('should give up after the retries are exhausted', async () => {
      videoRepo.save.mockRejectedValue(uniqueViolation('public_id'));

      await expect(service.initiateUpload('u1', dto(10))).rejects.toThrow(
        /max retries/,
      );
      expect(videoRepo.save).toHaveBeenCalledTimes(6);
    });

    it('should not retry on other errors', async () => {
      videoRepo.save.mockRejectedValue(new Error('boom'));

      await expect(service.initiateUpload('u1', dto(10))).rejects.toThrow(
        'boom',
      );
      expect(videoRepo.save).toHaveBeenCalledTimes(1);
    });

    it('should abort the opened multipart when persisting the upload_id fails', async () => {
      videoRepo.update.mockRejectedValue(new Error('db down'));

      await expect(service.initiateUpload('u1', dto(10))).rejects.toThrow(
        'db down',
      );
      expect(storage.abortMultipartUpload).toHaveBeenCalledTimes(1);
      expect(videoRepo.delete).toHaveBeenCalled();
    });

    it('should remove the draft when the multipart cannot be opened', async () => {
      storage.createMultipartUpload.mockRejectedValue(new Error('s3 down'));

      await expect(service.initiateUpload('u1', dto(10))).rejects.toThrow(
        's3 down',
      );
      const saved = videoRepo.save.mock.calls[0][0] as Video;
      expect(videoRepo.delete).toHaveBeenCalledWith({ id: saved.id });
    });
  });

  describe('resolveThumbnail', () => {
    beforeEach(() => {
      storage.getPresignedGetUrl.mockImplementation((key: string) =>
        Promise.resolve(`https://s/${key}`),
      );
    });

    it('should prefer the custom thumbnail over the generated one', async () => {
      const result = await service.resolveThumbnail({
        custom_thumbnail_key: 'videos/1/thumbnail-custom.png',
        thumbnail_key: 'videos/1/thumbnail.jpg',
      });

      expect(result?.url).toBe('https://s/videos/1/thumbnail-custom.png');
      expect(typeof result?.expiresAt).toBe('string');
    });

    it('should fall back to the generated thumbnail', async () => {
      const result = await service.resolveThumbnail({
        custom_thumbnail_key: null,
        thumbnail_key: 'videos/1/thumbnail.jpg',
      });

      expect(result?.url).toBe('https://s/videos/1/thumbnail.jpg');
    });

    it('should return null when no thumbnail exists', async () => {
      const result = await service.resolveThumbnail({
        custom_thumbnail_key: null,
        thumbnail_key: null,
      });

      expect(result).toBeNull();
      expect(storage.getPresignedGetUrl).not.toHaveBeenCalled();
    });
  });

  describe('management (update, publish, unpublish)', () => {
    const owned = (over: Record<string, unknown> = {}) => ({
      id: 'v1',
      public_id: 'abc',
      title: 'aula',
      original_filename: 'a.mp4',
      content_type: 'video/mp4',
      size_bytes: 1000,
      status: 'ready',
      error_reason: null,
      duration_seconds: null,
      width: null,
      height: null,
      video_codec: null,
      audio_codec: null,
      bit_rate: null,
      thumbnail_key: null,
      custom_thumbnail_key: null,
      description: 'antiga',
      category_id: 'c1',
      visibility: 'public',
      published_at: null,
      view_count: 0,
      like_count: 0,
      comment_count: 0,
      created_at: new Date('2026-01-01T00:00:00Z'),
      updated_at: new Date('2026-01-01T00:00:00Z'),
      channel: { user_id: 'u1' },
      ...over,
    });

    beforeEach(() => {
      categoryRepo.exists.mockResolvedValue(true);
    });

    describe('updateVideo', () => {
      it('should change only the properties present in the dto', async () => {
        videoRepo.findOne.mockResolvedValue(owned());

        const result = await service.updateVideo('u1', 'abc', {
          title: 'Novo',
        });

        const saved = videoRepo.save.mock.calls[0][0] as Video;
        expect(saved.title).toBe('Novo');
        expect(saved.description).toBe('antiga');
        expect(saved.category_id).toBe('c1');
        expect(saved.visibility).toBe('public');
        expect(result.title).toBe('Novo');
        expect(categoryRepo.exists).not.toHaveBeenCalled();
      });

      it('should clear the description with null', async () => {
        videoRepo.findOne.mockResolvedValue(owned());

        await service.updateVideo('u1', 'abc', { description: null });

        expect(
          (videoRepo.save.mock.calls[0][0] as Video).description,
        ).toBeNull();
      });

      it('should keep everything with an empty dto', async () => {
        videoRepo.findOne.mockResolvedValue(owned());

        const result = await service.updateVideo('u1', 'abc', {});

        expect(result).toMatchObject({
          title: 'aula',
          description: 'antiga',
          categoryId: 'c1',
          visibility: 'public',
        });
      });

      it('should reject an unknown category with CATEGORY_NOT_FOUND', async () => {
        videoRepo.findOne.mockResolvedValue(owned());
        categoryRepo.exists.mockResolvedValue(false);

        await expect(
          service.updateVideo('u1', 'abc', { categoryId: 'x' }),
        ).rejects.toMatchObject({ errorCode: 'CATEGORY_NOT_FOUND' });
        expect(videoRepo.save).not.toHaveBeenCalled();
      });

      it('should reject a null category on a published video', async () => {
        videoRepo.findOne.mockResolvedValue(
          owned({ published_at: new Date() }),
        );

        await expect(
          service.updateVideo('u1', 'abc', { categoryId: null }),
        ).rejects.toMatchObject({ errorCode: 'VIDEO_CATEGORY_REQUIRED' });
      });

      it('should accept a null category on an unpublished video', async () => {
        videoRepo.findOne.mockResolvedValue(owned());

        const result = await service.updateVideo('u1', 'abc', {
          categoryId: null,
        });

        expect(result.categoryId).toBeNull();
      });

      it('should throw VIDEO_NOT_FOUND for a video of another user', async () => {
        videoRepo.findOne.mockResolvedValue(
          owned({ channel: { user_id: 'u2' } }),
        );

        await expect(
          service.updateVideo('u1', 'abc', { title: 'x' }),
        ).rejects.toBeInstanceOf(VideoNotFoundException);
      });
    });

    describe('publishVideo', () => {
      it('should set published_at on a ready video with a category', async () => {
        videoRepo.findOne.mockResolvedValue(owned());

        const result = await service.publishVideo('u1', 'abc');

        expect(
          (videoRepo.save.mock.calls[0][0] as Video).published_at,
        ).toBeInstanceOf(Date);
        expect(typeof result.publishedAt).toBe('string');
      });

      it.each(['draft', 'processing', 'error'])(
        'should reject a %s video with VIDEO_NOT_READY',
        async (status) => {
          videoRepo.findOne.mockResolvedValue(owned({ status }));

          await expect(service.publishVideo('u1', 'abc')).rejects.toMatchObject(
            { errorCode: 'VIDEO_NOT_READY' },
          );
          expect(videoRepo.save).not.toHaveBeenCalled();
        },
      );

      it('should reject an already published video without changing published_at', async () => {
        const original = new Date('2026-02-02T00:00:00Z');
        const video = owned({ published_at: original });
        videoRepo.findOne.mockResolvedValue(video);

        await expect(service.publishVideo('u1', 'abc')).rejects.toMatchObject({
          errorCode: 'VIDEO_ALREADY_PUBLISHED',
        });
        expect(video.published_at).toBe(original);
      });

      it('should reject a video without category', async () => {
        videoRepo.findOne.mockResolvedValue(owned({ category_id: null }));

        await expect(service.publishVideo('u1', 'abc')).rejects.toMatchObject({
          errorCode: 'VIDEO_CATEGORY_REQUIRED',
        });
      });

      it('should check readiness before publication state and category', async () => {
        videoRepo.findOne.mockResolvedValue(
          owned({
            status: 'draft',
            category_id: null,
            published_at: new Date(),
          }),
        );

        await expect(service.publishVideo('u1', 'abc')).rejects.toMatchObject({
          errorCode: 'VIDEO_NOT_READY',
        });
      });
    });

    describe('unpublishVideo', () => {
      it('should clear published_at and keep the other fields', async () => {
        videoRepo.findOne.mockResolvedValue(
          owned({ published_at: new Date(), visibility: 'unlisted' }),
        );

        const result = await service.unpublishVideo('u1', 'abc');

        expect(result.publishedAt).toBeNull();
        expect(result.categoryId).toBe('c1');
        expect(result.visibility).toBe('unlisted');
      });

      it('should reject a video that is not published', async () => {
        videoRepo.findOne.mockResolvedValue(owned());

        await expect(service.unpublishVideo('u1', 'abc')).rejects.toMatchObject(
          { errorCode: 'VIDEO_NOT_PUBLISHED' },
        );
      });
    });
  });

  describe('replaceThumbnail', () => {
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const WEBP = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([1, 0, 0, 0]),
      Buffer.from('WEBPVP8 '),
    ]);
    const owned = (over: Record<string, unknown> = {}) => ({
      id: 'v1',
      public_id: 'abc',
      thumbnail_key: 'videos/v1/thumbnail.jpg',
      custom_thumbnail_key: null,
      created_at: new Date('2026-01-01T00:00:00Z'),
      updated_at: new Date('2026-01-01T00:00:00Z'),
      channel: { user_id: 'u1' },
      ...over,
    });

    beforeEach(() => {
      storage.putObject.mockResolvedValue(undefined);
      storage.deleteObject.mockResolvedValue(undefined);
      storage.getPresignedGetUrl.mockImplementation((key: string) =>
        Promise.resolve(`https://s/${key}`),
      );
    });

    it.each([
      [PNG, 'image/png', 'png'],
      [JPEG, 'image/jpeg', 'jpg'],
      [WEBP, 'image/webp', 'webp'],
    ])(
      'should store the detected type %#, ignoring the client mimetype',
      async (buffer, contentType, extension) => {
        videoRepo.findOne.mockResolvedValue(owned());

        const result = await service.replaceThumbnail('u1', 'abc', {
          buffer,
          mimetype: 'text/plain',
        } as never);

        const key = `videos/v1/thumbnail-custom.${extension}`;
        expect(storage.putObject).toHaveBeenCalledWith(
          key,
          buffer,
          contentType,
        );
        expect(
          (videoRepo.save.mock.calls[0][0] as Video).custom_thumbnail_key,
        ).toBe(key);
        expect(result.thumbnail?.url).toBe(`https://s/${key}`);
        expect(storage.deleteObject).not.toHaveBeenCalled();
      },
    );

    it('should delete the previous object only when the key changes', async () => {
      videoRepo.findOne.mockResolvedValue(
        owned({ custom_thumbnail_key: 'videos/v1/thumbnail-custom.png' }),
      );

      await service.replaceThumbnail('u1', 'abc', { buffer: JPEG });

      expect(storage.deleteObject).toHaveBeenCalledWith(
        'videos/v1/thumbnail-custom.png',
      );
    });

    it('should not delete anything when the new key equals the old one', async () => {
      videoRepo.findOne.mockResolvedValue(
        owned({ custom_thumbnail_key: 'videos/v1/thumbnail-custom.png' }),
      );

      await service.replaceThumbnail('u1', 'abc', { buffer: PNG });

      expect(storage.deleteObject).not.toHaveBeenCalled();
    });

    it('should never touch the generated thumbnail_key', async () => {
      const video = owned();
      videoRepo.findOne.mockResolvedValue(video);

      await service.replaceThumbnail('u1', 'abc', { buffer: PNG });

      expect(video.thumbnail_key).toBe('videos/v1/thumbnail.jpg');
      expect(storage.deleteObject).not.toHaveBeenCalledWith(
        'videos/v1/thumbnail.jpg',
      );
    });

    it('should leave the database unchanged when the storage upload fails', async () => {
      videoRepo.findOne.mockResolvedValue(owned());
      storage.putObject.mockRejectedValue(new Error('s3 down'));

      await expect(
        service.replaceThumbnail('u1', 'abc', { buffer: PNG }),
      ).rejects.toThrow('s3 down');
      expect(videoRepo.save).not.toHaveBeenCalled();
    });

    it('should reject bytes that are not a supported image', async () => {
      videoRepo.findOne.mockResolvedValue(owned());

      await expect(
        service.replaceThumbnail('u1', 'abc', { buffer: Buffer.from('texto') }),
      ).rejects.toMatchObject({ status: 422 });
      expect(storage.putObject).not.toHaveBeenCalled();
    });
  });

  describe('listOwnVideos', () => {
    const query = {
      page: 1,
      pageSize: 20,
      sortBy: 'created_at',
      order: 'desc',
    } as never;

    it('should throw CHANNEL_NOT_FOUND for a user without channel', async () => {
      channelRepo.findOne.mockResolvedValue(null);

      await expect(service.listOwnVideos('u1', query)).rejects.toBeInstanceOf(
        ChannelNotFoundException,
      );
    });

    it('should map items with the panel label and the effective thumbnail', async () => {
      const qb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(1),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        offset: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          {
            public_id: 'abc',
            title: 'aula',
            status: 'ready',
            visibility: 'public',
            published_at: null,
            view_count: 3,
            like_count: 2,
            comment_count: 1,
            thumbnail_key: 'videos/v1/thumbnail.jpg',
            custom_thumbnail_key: null,
            created_at: new Date('2026-01-01T00:00:00Z'),
          },
        ]),
      };
      (videoRepo as Record<string, unknown>).createQueryBuilder = jest
        .fn()
        .mockReturnValue(qb);
      storage.getPresignedGetUrl.mockResolvedValue('https://s/thumb');

      const result = await service.listOwnVideos('u1', {
        ...(query as object),
        status: 'draft',
      } as never);

      expect(result).toMatchObject({ total: 1, page: 1, pageSize: 20 });
      expect(result.items[0]).toMatchObject({
        publicId: 'abc',
        status: 'draft',
        viewCount: 3,
        likeCount: 2,
        commentCount: 1,
        publishedAt: null,
      });
      expect(result.items[0].thumbnail?.url).toBe('https://s/thumb');
      expect(qb.andWhere).toHaveBeenCalledTimes(1);
      expect(qb.offset).toHaveBeenCalledWith(0);
      expect(qb.limit).toHaveBeenCalledWith(20);
    });
  });
});
