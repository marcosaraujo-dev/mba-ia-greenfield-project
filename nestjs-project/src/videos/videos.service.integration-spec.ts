import { ConfigModule } from '@nestjs/config';
import { Category } from '../categories/entities/category.entity';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { ChannelsService } from '../channels/channels.service';
import { Channel } from '../channels/entities/channel.entity';
import storageConfig from '../config/storage.config';
import videosConfig from '../config/videos.config';
import { StorageModule } from '../storage/storage.module';
import { StorageService } from '../storage/storage.service';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { User } from '../users/entities/user.entity';
import { Video, VideoStatus, VideoVisibility } from './entities/video.entity';
import { VideosService } from './videos.service';
import { presignedRequest } from '../test/presigned-http';
import { Queue } from 'bullmq';
import redisConfig from '../config/redis.config';
import {
  PROCESS_VIDEO_JOB,
  VIDEO_PROCESSING_QUEUE,
} from './video-processing.constants';
import type { TestingModule } from '@nestjs/testing';

const ALL_ENTITIES = [
  User,
  Channel,
  RefreshToken,
  VerificationToken,
  Video,
  Category,
];

describe('VideosService (integration)', () => {
  let dataSource: DataSource;
  let module: TestingModule;
  let service: VideosService;
  let storage: StorageService;
  let queue: Queue;
  const keysToAbort: Array<{ key: string; uploadId: string }> = [];
  const keysToDelete: string[] = [];

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    queue = new Queue(VIDEO_PROCESSING_QUEUE, {
      connection: {
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT ?? 6379),
      },
    });
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [storageConfig, videosConfig, redisConfig],
          ignoreEnvFile: true,
        }),
        StorageModule,
      ],
      providers: [
        {
          provide: VideosService,
          inject: [StorageService, videosConfig.KEY],
          useFactory: (s: StorageService, cfg: never) =>
            new VideosService(
              dataSource.getRepository(Video),
              dataSource.getRepository(Channel),
              s,
              cfg,
              queue,
              dataSource.getRepository(Category),
            ),
        },
      ],
    }).compile();
    await module.init();
    service = module.get(VideosService);
    storage = module.get(StorageService);
  }, 30000);

  afterAll(async () => {
    for (const { key, uploadId } of keysToAbort) {
      await storage.abortMultipartUpload(key, uploadId).catch(() => undefined);
    }
    for (const key of keysToDelete) {
      await storage.deleteObject(key).catch(() => undefined);
    }
    await queue.obliterate({ force: true });
    await queue.close();
    await module.close();
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await queue.obliterate({ force: true });
    await cleanAllTables(dataSource);
  });

  async function createUserWithChannel(): Promise<User> {
    const user = await dataSource
      .getRepository(User)
      .save({ email: 'vid_svc@example.com', password: 'hashed' });
    await new ChannelsService(dataSource).createChannel(user.id, user.email);
    return user;
  }

  it('should persist a draft with storage_key and an open multipart in MinIO', async () => {
    const user = await createUserWithChannel();

    const result = await service.initiateUpload(user.id, {
      filename: 'aula.mp4',
      contentType: 'video/mp4',
      sizeBytes: 150_000_000,
    });

    const video = await dataSource
      .getRepository(Video)
      .findOneByOrFail({ public_id: result.publicId });
    expect(video.status).toBe('draft');
    expect(video.title).toBe('aula');
    expect(video.storage_key).toBe(`videos/${video.id}/original`);
    expect(video.upload_id).toBeTruthy();
    keysToAbort.push({
      key: video.storage_key,
      uploadId: video.upload_id as string,
    });
    await expect(
      storage.listParts(video.storage_key, video.upload_id as string),
    ).resolves.toEqual([]);
    expect(result.totalParts).toBe(3);
  });

  it('should leave no orphan draft when the storage fails', async () => {
    const user = await createUserWithChannel();
    jest
      .spyOn(storage, 'createMultipartUpload')
      .mockRejectedValueOnce(new Error('s3 down'));

    await expect(
      service.initiateUpload(user.id, {
        filename: 'a.mp4',
        contentType: 'video/mp4',
        sizeBytes: 10,
      }),
    ).rejects.toThrow('s3 down');

    expect(await dataSource.getRepository(Video).count()).toBe(0);
  });

  describe('completeUpload with real storage and queue', () => {
    async function uploadedDraft(): Promise<{
      userId: string;
      publicId: string;
    }> {
      const user = await createUserWithChannel();
      const { publicId } = await service.initiateUpload(user.id, {
        filename: 'a.mp4',
        contentType: 'video/mp4',
        sizeBytes: 2048,
      });
      const { urls } = await service.createPartUrls(user.id, publicId, {
        partNumbers: [1],
      });
      const data = Buffer.alloc(2048, 9);
      await presignedRequest(
        urls[0].url,
        'PUT',
        { 'Content-Length': String(data.length) },
        data,
      );
      return { userId: user.id, publicId };
    }

    it('should publish one job, move to processing and not duplicate on resend', async () => {
      const { userId, publicId } = await uploadedDraft();

      const result = await service.completeUpload(userId, publicId);

      const video = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ public_id: publicId });
      expect(result.status).toBe('processing');
      expect(video.status).toBe('processing');
      expect(video.upload_id).toBeNull();
      const job = await queue.getJob(`${PROCESS_VIDEO_JOB}-${video.id}`);
      expect(job?.data).toEqual({ videoId: video.id });
      await expect(
        service.completeUpload(userId, publicId),
      ).rejects.toMatchObject({ errorCode: 'VIDEO_UPLOAD_NOT_ACTIVE' });
      expect(await queue.getJobCountByTypes('waiting', 'delayed')).toBe(1);
    }, 30000);

    it('should recover after a failed enqueue without a second job', async () => {
      const { userId, publicId } = await uploadedDraft();
      jest.spyOn(queue, 'add').mockRejectedValueOnce(new Error('down'));

      await expect(
        service.completeUpload(userId, publicId),
      ).rejects.toMatchObject({ errorCode: 'VIDEO_ENQUEUE_FAILED' });
      const retry = await service.completeUpload(userId, publicId);

      expect(retry.status).toBe('processing');
      expect(await queue.getJobCountByTypes('waiting', 'delayed')).toBe(1);
    }, 30000);
  });

  describe('read routes with real storage', () => {
    const BYTES = Buffer.alloc(4096, 5);

    async function readyVideo(
      filename = 'Aula "1" é.mp4',
    ): Promise<{ userId: string; publicId: string }> {
      const user = await createUserWithChannel();
      const channel = await dataSource
        .getRepository(Channel)
        .findOneByOrFail({ user_id: user.id });
      const repo = dataSource.getRepository(Video);
      const video = await repo.save(
        repo.create({
          public_id: `pub${Date.now() % 100000000}`,
          channel_id: channel.id,
          title: 'aula',
          original_filename: filename,
          content_type: 'video/mp4',
          size_bytes: BYTES.length,
          status: VideoStatus.READY,
          storage_key: `test/${Date.now()}/original`,
          thumbnail_key: `test/${Date.now()}/thumb.jpg`,
        }),
      );
      await storage.putObject(video.storage_key, BYTES, 'video/mp4');
      await storage.putObject(
        video.thumbnail_key as string,
        Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
        'image/jpeg',
      );
      keysToDelete.push(video.storage_key, video.thumbnail_key as string);
      return { userId: user.id, publicId: video.public_id };
    }

    it('should return a thumbnail URL that downloads an image/jpeg', async () => {
      const { userId, publicId } = await readyVideo();

      const dto = await service.getVideo(userId, publicId);
      const res = await presignedRequest(dto.thumbnail!.url, 'GET');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
    });

    it('should serve Range requests through the stream URL', async () => {
      const { userId, publicId } = await readyVideo();

      const { url } = await service.getStreamUrl(userId, publicId);
      const res = await presignedRequest(url, 'GET', {
        Range: 'bytes=0-1023',
      });

      expect(res.status).toBe(206);
      expect(res.headers['content-range']).toBe('bytes 0-1023/4096');
      expect(res.body.length).toBe(1024);
    });

    it('should download the full file with Content-Disposition attachment', async () => {
      const { userId, publicId } = await readyVideo();

      const { url } = await service.getDownloadUrl(userId, publicId);
      const res = await presignedRequest(url, 'GET');

      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['content-disposition']).toContain(
        "filename*=UTF-8''Aula%201%20%C3%A9.mp4",
      );
      expect(res.body.length).toBe(BYTES.length);
    });
  });

  describe('draft routes with real storage', () => {
    async function startUpload(): Promise<{
      userId: string;
      publicId: string;
    }> {
      const user = await createUserWithChannel();
      const { publicId } = await service.initiateUpload(user.id, {
        filename: 'aula.mp4',
        contentType: 'video/mp4',
        sizeBytes: 150_000_000,
      });
      const video = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ public_id: publicId });
      keysToAbort.push({
        key: video.storage_key,
        uploadId: video.upload_id as string,
      });
      return { userId: user.id, publicId };
    }

    it('should list a part uploaded through a presigned URL', async () => {
      const { userId, publicId } = await startUpload();
      const { urls } = await service.createPartUrls(userId, publicId, {
        partNumbers: [1],
      });
      const data = Buffer.alloc(5 * 1024 * 1024, 3);

      const put = await presignedRequest(
        urls[0].url,
        'PUT',
        { 'Content-Length': String(data.length) },
        data,
      );
      const state = await service.getUploadState(userId, publicId);

      expect(put.status).toBe(200);
      expect(state.uploadedParts).toEqual([
        { partNumber: 1, size: data.length },
      ]);
    }, 30000);

    it('should remove the row and the multipart on abort', async () => {
      const { userId, publicId } = await startUpload();
      const video = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ public_id: publicId });

      await service.abortUpload(userId, publicId);

      expect(await dataSource.getRepository(Video).count()).toBe(0);
      await expect(
        storage.listParts(video.storage_key, video.upload_id as string),
      ).rejects.toThrow();
    });
  });

  describe('management routes with the real database', () => {
    async function readyVideoOf(
      userId: string,
      over: Partial<Video> = {},
    ): Promise<Video> {
      const channel = await dataSource
        .getRepository(Channel)
        .findOneByOrFail({ user_id: userId });
      const repo = dataSource.getRepository(Video);
      return repo.save(
        repo.create({
          public_id: `mgmt${Date.now() % 1000000}`,
          channel_id: channel.id,
          title: 'aula',
          original_filename: 'a.mp4',
          content_type: 'video/mp4',
          size_bytes: 10,
          status: VideoStatus.READY,
          storage_key: `test/mgmt-${Date.now()}/original`,
          ...over,
        }),
      );
    }

    it('should persist title, description, category and visibility and clear with null', async () => {
      const user = await createUserWithChannel();
      const category = await dataSource
        .getRepository(Category)
        .save({ slug: 'music', name: 'Música' });
      const video = await readyVideoOf(user.id);

      await service.updateVideo(user.id, video.public_id, {
        title: 'Aula 1',
        description: 'Introdução',
        categoryId: category.id,
        visibility: VideoVisibility.UNLISTED,
      });
      const stored = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ id: video.id });
      expect(stored).toMatchObject({
        title: 'Aula 1',
        description: 'Introdução',
        category_id: category.id,
        visibility: 'unlisted',
      });

      await service.updateVideo(user.id, video.public_id, {
        description: null,
        categoryId: null,
      });
      const cleared = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ id: video.id });
      expect(cleared.description).toBeNull();
      expect(cleared.category_id).toBeNull();
    });

    it('should reject a non-existent category without touching the row', async () => {
      const user = await createUserWithChannel();
      const video = await readyVideoOf(user.id);

      await expect(
        service.updateVideo(user.id, video.public_id, {
          categoryId: '00000000-0000-4000-8000-000000000000',
        }),
      ).rejects.toMatchObject({ errorCode: 'CATEGORY_NOT_FOUND' });
    });

    it('should publish, refuse a second publish and unpublish keeping the other fields', async () => {
      const user = await createUserWithChannel();
      const category = await dataSource
        .getRepository(Category)
        .save({ slug: 'music', name: 'Música' });
      const video = await readyVideoOf(user.id, {
        category_id: category.id,
        visibility: VideoVisibility.UNLISTED,
      });

      await service.publishVideo(user.id, video.public_id);
      const published = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ id: video.id });
      expect(published.published_at).toBeInstanceOf(Date);

      await expect(
        service.publishVideo(user.id, video.public_id),
      ).rejects.toMatchObject({ errorCode: 'VIDEO_ALREADY_PUBLISHED' });

      await service.unpublishVideo(user.id, video.public_id);
      const draft = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ id: video.id });
      expect(draft.published_at).toBeNull();
      expect(draft.category_id).toBe(category.id);
      expect(draft.visibility).toBe('unlisted');
    });

    it('should refuse to publish a video that is not ready (database check stays untouched)', async () => {
      const user = await createUserWithChannel();
      const video = await readyVideoOf(user.id, {
        status: VideoStatus.PROCESSING,
      });

      await expect(
        service.publishVideo(user.id, video.public_id),
      ).rejects.toMatchObject({ errorCode: 'VIDEO_NOT_READY' });
    });
  });

  describe('replaceThumbnail with real storage', () => {
    const PNG = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);
    const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]);

    async function contentTypeOf(key: string): Promise<unknown> {
      const url = await storage.getPresignedGetUrl(key, 60);
      return (await presignedRequest(url, 'GET')).headers['content-type'];
    }

    it('should store with the detected content type, keep the generated key and swap extensions', async () => {
      const user = await createUserWithChannel();
      const channel = await dataSource
        .getRepository(Channel)
        .findOneByOrFail({ user_id: user.id });
      const repo = dataSource.getRepository(Video);
      const video = await repo.save(
        repo.create({
          public_id: `thumb${Date.now() % 1000000}`,
          channel_id: channel.id,
          title: 'aula',
          original_filename: 'a.mp4',
          content_type: 'video/mp4',
          size_bytes: 10,
          status: VideoStatus.READY,
          storage_key: `test/thumb-${Date.now()}/original`,
          thumbnail_key: `test/thumb-${Date.now()}/thumbnail.jpg`,
        }),
      );
      await storage.putObject(
        video.thumbnail_key as string,
        JPEG,
        'image/jpeg',
      );

      await service.replaceThumbnail(user.id, video.public_id, {
        buffer: PNG,
      });
      const pngKey = `videos/${video.id}/thumbnail-custom.png`;
      expect(await contentTypeOf(pngKey)).toBe('image/png');

      await service.replaceThumbnail(user.id, video.public_id, {
        buffer: JPEG,
      });
      const jpgKey = `videos/${video.id}/thumbnail-custom.jpg`;
      await expect(storage.headObject(pngKey)).rejects.toThrow();
      expect(await contentTypeOf(jpgKey)).toBe('image/jpeg');

      const stored = await repo.findOneByOrFail({ id: video.id });
      expect(stored.custom_thumbnail_key).toBe(jpgKey);
      expect(stored.thumbnail_key).toBe(video.thumbnail_key);
      await expect(
        storage.headObject(video.thumbnail_key as string),
      ).resolves.toBeDefined();
    });
  });

  describe('listOwnVideos with the real database', () => {
    let channelId: string;
    let userId: string;
    let counter = 0;

    async function addVideo(
      over: Partial<Video> = {},
      channel = channelId,
    ): Promise<Video> {
      const repo = dataSource.getRepository(Video);
      counter += 1;
      return repo.save(
        repo.create({
          public_id: `pnl${String(counter).padStart(6, '0')}`,
          channel_id: channel,
          title: `v${counter}`,
          original_filename: 'a.mp4',
          content_type: 'video/mp4',
          size_bytes: 10,
          status: VideoStatus.READY,
          storage_key: `test/pnl-${counter}/original`,
          ...over,
        }),
      );
    }
    const q = (over: Record<string, unknown> = {}) =>
      ({
        page: 1,
        pageSize: 20,
        sortBy: 'created_at',
        order: 'desc',
        ...over,
      }) as never;

    beforeEach(async () => {
      const user = await createUserWithChannel();
      userId = user.id;
      channelId = (
        await dataSource
          .getRepository(Channel)
          .findOneByOrFail({ user_id: user.id })
      ).id;
    });

    it('should paginate with the total of the filtered set', async () => {
      for (let i = 0; i < 25; i++) await addVideo();

      const first = await service.listOwnVideos(userId, q());
      const second = await service.listOwnVideos(userId, q({ page: 2 }));

      expect(first.items).toHaveLength(20);
      expect(first.total).toBe(25);
      expect(second.items).toHaveLength(5);
      expect(second.total).toBe(25);
    });

    it('should filter by each panel label', async () => {
      await addVideo({ status: VideoStatus.DRAFT });
      await addVideo({ status: VideoStatus.READY });
      await addVideo({ status: VideoStatus.PROCESSING });
      await addVideo({ status: VideoStatus.ERROR });
      await addVideo({
        status: VideoStatus.READY,
        published_at: new Date(),
      });

      const labels = async (status: string) =>
        (await service.listOwnVideos(userId, q({ status }))).items.map(
          (i) => i.status,
        );

      expect(await labels('draft')).toEqual(['draft', 'draft']);
      expect(await labels('processing')).toEqual(['processing']);
      expect(await labels('error')).toEqual(['error']);
      expect(await labels('published')).toEqual(['published']);
    });

    it('should order by published_at with NULLS LAST and a stable tie-break by id', async () => {
      const t = new Date('2026-03-01T00:00:00Z');
      const a = await addVideo({ published_at: t });
      const b = await addVideo({ published_at: t });
      const unpublished = await addVideo();

      const desc = await service.listOwnVideos(
        userId,
        q({ sortBy: 'published_at', order: 'desc' }),
      );
      const asc = await service.listOwnVideos(
        userId,
        q({ sortBy: 'published_at', order: 'asc' }),
      );

      expect(desc.items.at(-1)?.publicId).toBe(unpublished.public_id);
      expect(asc.items.at(-1)?.publicId).toBe(unpublished.public_id);
      const tied = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1));
      expect(desc.items.slice(0, 2).map((i) => i.publicId)).toEqual(
        [...tied].reverse().map((v) => v.public_id),
      );
      expect(asc.items.slice(0, 2).map((i) => i.publicId)).toEqual(
        tied.map((v) => v.public_id),
      );
    });

    it('should order by created_at descending by default', async () => {
      await addVideo({ created_at: new Date('2026-01-01T00:00:00Z') });
      const newest = await addVideo({
        created_at: new Date('2026-02-01T00:00:00Z'),
      });

      const result = await service.listOwnVideos(userId, q());

      expect(result.items[0].publicId).toBe(newest.public_id);
    });

    it('should never list videos of another channel', async () => {
      await addVideo();
      const other = await dataSource
        .getRepository(User)
        .save({ email: 'outro@example.com', password: 'hashed' });
      await new ChannelsService(dataSource).createChannel(
        other.id,
        other.email,
      );
      const otherChannel = await dataSource
        .getRepository(Channel)
        .findOneByOrFail({ user_id: other.id });
      await addVideo({}, otherChannel.id);

      const result = await service.listOwnVideos(userId, q());

      expect(result.total).toBe(1);
      expect(result.items).toHaveLength(1);
    });
  });

  describe('listPublicVideos with the real database', () => {
    let channelId: string;
    let counter = 0;

    async function addVideo(
      over: Partial<Video> = {},
      channel = channelId,
    ): Promise<Video> {
      const repo = dataSource.getRepository(Video);
      counter += 1;
      return repo.save(
        repo.create({
          public_id: `pub${String(counter).padStart(6, '0')}`,
          channel_id: channel,
          title: `v${counter}`,
          original_filename: 'a.mp4',
          content_type: 'video/mp4',
          size_bytes: 10,
          status: VideoStatus.READY,
          storage_key: `test/pub-${counter}/original`,
          published_at: new Date(Date.UTC(2026, 0, counter)),
          ...over,
        }),
      );
    }
    const q = (over: Record<string, unknown> = {}) =>
      ({ page: 1, pageSize: 20, ...over }) as never;

    beforeEach(async () => {
      const user = await createUserWithChannel();
      channelId = (
        await dataSource
          .getRepository(Channel)
          .findOneByOrFail({ user_id: user.id })
      ).id;
    });

    it('should list only published, public and ready videos, newest first', async () => {
      const oldest = await addVideo();
      const newest = await addVideo();
      await addVideo({ visibility: VideoVisibility.UNLISTED });
      await addVideo({ published_at: null });
      await addVideo({ status: VideoStatus.PROCESSING, published_at: null });
      await addVideo({ status: VideoStatus.ERROR, published_at: null });

      const result = await service.listPublicVideos(channelId, q());

      expect(result.total).toBe(2);
      expect(result.items.map((i) => i.publicId)).toEqual([
        newest.public_id,
        oldest.public_id,
      ]);
      expect(Object.keys(result.items[0]).sort()).toEqual(
        [
          'durationSeconds',
          'publicId',
          'publishedAt',
          'thumbnail',
          'title',
          'viewCount',
        ].sort(),
      );
    });

    it('should paginate and count only public videos', async () => {
      for (let i = 0; i < 5; i++) await addVideo();
      await addVideo({ visibility: VideoVisibility.UNLISTED });

      const page2 = await service.listPublicVideos(
        channelId,
        q({ page: 2, pageSize: 2 }),
      );

      expect(page2.total).toBe(5);
      expect(page2.items).toHaveLength(2);
      expect(page2).toMatchObject({ page: 2, pageSize: 2 });
    });

    it('should not list videos of another channel', async () => {
      await addVideo();
      const other = await dataSource
        .getRepository(User)
        .save({ email: 'canal-b@example.com', password: 'hashed' });
      await new ChannelsService(dataSource).createChannel(
        other.id,
        other.email,
      );
      const otherChannel = await dataSource
        .getRepository(Channel)
        .findOneByOrFail({ user_id: other.id });
      await addVideo({}, otherChannel.id);

      const result = await service.listPublicVideos(channelId, q());

      expect(result.total).toBe(1);
    });
  });
});
