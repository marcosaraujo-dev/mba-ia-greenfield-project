import { readFile } from 'node:fs/promises';
import { Category } from '../categories/entities/category.entity';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { Channel } from '../channels/entities/channel.entity';
import storageConfig from '../config/storage.config';
import { MediaModule } from '../media/media.module';
import { MediaProbeService } from '../media/media-probe.service';
import { ThumbnailService } from '../media/thumbnail.service';
import { StorageModule } from '../storage/storage.module';
import { StorageService } from '../storage/storage.service';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { createMediaFixtures } from '../test/media-fixtures';
import { User } from '../users/entities/user.entity';
import { Video, VideoStatus } from './entities/video.entity';
import { VideoProcessor } from './video.processor';
import type { Job } from 'bullmq';
import type { TestingModule } from '@nestjs/testing';
import type { MediaFixtures } from '../test/media-fixtures';

const ALL_ENTITIES = [
  User,
  Channel,
  RefreshToken,
  VerificationToken,
  Video,
  Category,
];

describe('VideoProcessor (integration, PostgreSQL + MinIO + ffmpeg)', () => {
  let dataSource: DataSource;
  let module: TestingModule;
  let processor: VideoProcessor;
  let storage: StorageService;
  let fixtures: MediaFixtures;
  const keys: string[] = [];

  const job = (videoId: string, attemptsMade = 1) =>
    ({
      data: { videoId },
      attemptsMade,
      opts: { attempts: 3 },
    }) as unknown as Job<{ videoId: string }>;

  async function processingVideo(file: string): Promise<Video> {
    const user = await dataSource
      .getRepository(User)
      .save({ email: `proc${Date.now()}@example.com`, password: 'x' });
    const channel = await dataSource.getRepository(Channel).save({
      name: 'c',
      nickname: `n${Date.now()}`,
      user_id: user.id,
    });
    const repo = dataSource.getRepository(Video);
    const probe = await repo.save(
      repo.create({
        public_id: `p${Date.now() % 1_000_000_000}`,
        channel_id: channel.id,
        title: 't',
        original_filename: 'a.mp4',
        content_type: 'video/mp4',
        size_bytes: 1,
        status: VideoStatus.PROCESSING,
        storage_key: `test/proc-${Date.now()}/original`,
      }),
    );
    await storage.putObject(
      probe.storage_key,
      await readFile(file),
      'video/mp4',
    );
    keys.push(probe.storage_key, `videos/${probe.id}/thumbnail.jpg`);
    return probe;
  }

  beforeAll(async () => {
    fixtures = await createMediaFixtures();
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [storageConfig],
          ignoreEnvFile: true,
        }),
        StorageModule,
        MediaModule,
      ],
    }).compile();
    await module.init();
    storage = module.get(StorageService);
    processor = new VideoProcessor(
      dataSource.getRepository(Video),
      storage,
      module.get(MediaProbeService),
      module.get(ThumbnailService),
    );
  }, 60000);

  afterAll(async () => {
    for (const key of keys) {
      await storage.deleteObject(key).catch(() => undefined);
    }
    await fixtures.cleanup();
    await module.close();
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  it('should turn a processing mp4 into ready with metadata and thumbnail', async () => {
    const video = await processingVideo(fixtures.videoWithAudio);

    await processor.process(job(video.id));

    const saved = await dataSource
      .getRepository(Video)
      .findOneByOrFail({ id: video.id });
    expect(saved.status).toBe('ready');
    expect(saved.width).toBe(320);
    expect(saved.height).toBe(240);
    expect(saved.video_codec).toBe('h264');
    expect(saved.audio_codec).toBe('aac');
    expect(saved.bit_rate).toBeGreaterThan(0);
    expect(saved.duration_seconds).toBeGreaterThan(2.5);
    expect(saved.thumbnail_key).toBe(`videos/${video.id}/thumbnail.jpg`);
    const thumbnail = await storage.headObject(saved.thumbnail_key as string);
    expect(thumbnail.contentLength).toBeGreaterThan(0);
  }, 60000);

  it('should keep the same final state when processed twice', async () => {
    const video = await processingVideo(fixtures.videoWithAudio);
    await processor.process(job(video.id));
    const first = await dataSource
      .getRepository(Video)
      .findOneByOrFail({ id: video.id });

    await processor.process(job(video.id));

    const second = await dataSource
      .getRepository(Video)
      .findOneByOrFail({ id: video.id });
    expect(second).toEqual(first);
  }, 60000);

  it.each([
    ['notMedia', 'MEDIA_PROBE_FAILED'],
    ['audioOnly', 'NO_VIDEO_STREAM'],
  ] as const)(
    'should end in error with %s after the last attempt',
    async (fixture, reason) => {
      const video = await processingVideo(fixtures[fixture]);
      const failing = await processor
        .process(job(video.id))
        .catch((e) => e as Error);

      await processor.onFailed(job(video.id, 2), failing as Error);
      expect(
        (
          await dataSource
            .getRepository(Video)
            .findOneByOrFail({ id: video.id })
        ).status,
      ).toBe('processing');

      await processor.onFailed(job(video.id, 3), failing as Error);
      const saved = await dataSource
        .getRepository(Video)
        .findOneByOrFail({ id: video.id });
      expect(saved.status).toBe('error');
      expect(saved.error_reason).toBe(reason);
    },
    60000,
  );

  it('should classify a failed thumbnail upload as THUMBNAIL_FAILED', async () => {
    const video = await processingVideo(fixtures.videoWithAudio);
    jest.spyOn(storage, 'putObject').mockRejectedValueOnce(new Error('down'));

    const error = await processor
      .process(job(video.id))
      .catch((e) => e as Error);
    await processor.onFailed(job(video.id, 3), error as Error);

    const saved = await dataSource
      .getRepository(Video)
      .findOneByOrFail({ id: video.id });
    expect(saved.error_reason).toBe('THUMBNAIL_FAILED');
  }, 60000);

  it('should fail a draft attempt and succeed once the video is processing', async () => {
    const video = await processingVideo(fixtures.videoWithAudio);
    await dataSource
      .getRepository(Video)
      .update({ id: video.id }, { status: VideoStatus.DRAFT });

    await expect(processor.process(job(video.id))).rejects.toThrow();
    expect(
      (await dataSource.getRepository(Video).findOneByOrFail({ id: video.id }))
        .status,
    ).toBe('draft');
    await dataSource
      .getRepository(Video)
      .update({ id: video.id }, { status: VideoStatus.PROCESSING });
    await processor.process(job(video.id));

    expect(
      (await dataSource.getRepository(Video).findOneByOrFail({ id: video.id }))
        .status,
    ).toBe('ready');
  }, 60000);
});
