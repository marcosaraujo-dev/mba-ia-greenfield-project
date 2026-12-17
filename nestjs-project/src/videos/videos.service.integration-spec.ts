import { ConfigModule } from '@nestjs/config';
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
import { Video, VideoStatus } from './entities/video.entity';
import { VideosService } from './videos.service';
import { presignedRequest } from '../test/presigned-http';
import { Queue } from 'bullmq';
import redisConfig from '../config/redis.config';
import {
  PROCESS_VIDEO_JOB,
  VIDEO_PROCESSING_QUEUE,
} from './video-processing.constants';
import type { TestingModule } from '@nestjs/testing';

const ALL_ENTITIES = [User, Channel, RefreshToken, VerificationToken, Video];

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
});
