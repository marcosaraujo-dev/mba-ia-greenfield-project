import { MediaProcessingError } from '../media/media-processing.error';
import { VideoProcessor } from './video.processor';
import type { Job } from 'bullmq';
import type { Repository } from 'typeorm';
import type { MediaProbeService } from '../media/media-probe.service';
import type { ThumbnailService } from '../media/thumbnail.service';
import type { StorageService } from '../storage/storage.service';
import type { Video } from './entities/video.entity';

const METADATA = {
  durationSeconds: 3.2,
  width: 320,
  height: 240,
  videoCodec: 'h264',
  audioCodec: 'aac',
  bitRate: 120000,
};

describe('VideoProcessor', () => {
  const repo = { findOneBy: jest.fn(), update: jest.fn() };
  const storage = { getInternalGetUrl: jest.fn(), putObject: jest.fn() };
  const probe = { probe: jest.fn() };
  const thumbnails = { generate: jest.fn() };
  const processor = new VideoProcessor(
    repo as unknown as Repository<Video>,
    storage as unknown as StorageService,
    probe as unknown as MediaProbeService,
    thumbnails as unknown as ThumbnailService,
  );
  const job = (attemptsMade = 1, attempts = 3) =>
    ({
      data: { videoId: 'v1' },
      attemptsMade,
      opts: { attempts },
    }) as unknown as Job<{ videoId: string }>;

  beforeEach(() => {
    jest.resetAllMocks();
    storage.getInternalGetUrl.mockResolvedValue('http://minio/o');
    probe.probe.mockResolvedValue(METADATA);
    thumbnails.generate.mockResolvedValue(Buffer.from([1, 2, 3]));
    storage.putObject.mockResolvedValue(undefined);
  });

  describe('process', () => {
    it.each(['ready', 'error'])(
      'should be a no-op for %s videos',
      async (s) => {
        repo.findOneBy.mockResolvedValue({ id: 'v1', status: s });

        await processor.process(job());

        expect(probe.probe).not.toHaveBeenCalled();
        expect(repo.update).not.toHaveBeenCalled();
      },
    );

    it('should be a no-op when the video no longer exists', async () => {
      repo.findOneBy.mockResolvedValue(null);

      await processor.process(job());

      expect(repo.update).not.toHaveBeenCalled();
    });

    it('should fail a retryable attempt for a draft video without touching it', async () => {
      repo.findOneBy.mockResolvedValue({ id: 'v1', status: 'draft' });

      await expect(processor.process(job())).rejects.toThrow(/still draft/);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('should store metadata and thumbnail and mark the video ready', async () => {
      repo.findOneBy.mockResolvedValue({
        id: 'v1',
        status: 'processing',
        storage_key: 'videos/v1/original',
      });

      await processor.process(job());

      expect(storage.putObject).toHaveBeenCalledWith(
        'videos/v1/thumbnail.jpg',
        expect.any(Buffer),
        'image/jpeg',
      );
      expect(repo.update).toHaveBeenCalledWith(
        { id: 'v1' },
        expect.objectContaining({
          status: 'ready',
          error_reason: null,
          thumbnail_key: 'videos/v1/thumbnail.jpg',
          duration_seconds: 3.2,
          width: 320,
          video_codec: 'h264',
          audio_codec: 'aac',
          bit_rate: 120000,
        }),
      );
    });

    it('should classify a thumbnail upload failure as THUMBNAIL_FAILED', async () => {
      repo.findOneBy.mockResolvedValue({
        id: 'v1',
        status: 'processing',
        storage_key: 'k',
      });
      storage.putObject.mockRejectedValue(new Error('s3 down'));

      await expect(processor.process(job())).rejects.toMatchObject({
        reason: 'THUMBNAIL_FAILED',
      });
    });

    it('should classify a storage read failure as MEDIA_PROBE_FAILED', async () => {
      repo.findOneBy.mockResolvedValue({
        id: 'v1',
        status: 'processing',
        storage_key: 'k',
      });
      storage.getInternalGetUrl.mockRejectedValue(new Error('s3 down'));

      await expect(processor.process(job())).rejects.toMatchObject({
        reason: 'MEDIA_PROBE_FAILED',
      });
    });
  });

  describe('onFailed', () => {
    it('should mark the video as error on the last attempt', async () => {
      await processor.onFailed(
        job(3, 3),
        new MediaProcessingError('NO_VIDEO_STREAM'),
      );

      expect(repo.update).toHaveBeenCalledWith(
        { id: 'v1', status: 'processing' },
        { status: 'error', error_reason: 'NO_VIDEO_STREAM' },
      );
    });

    it('should not touch the row before the last attempt', async () => {
      await processor.onFailed(job(2, 3), new Error('boom'));

      expect(repo.update).not.toHaveBeenCalled();
    });

    it('should fall back to MEDIA_PROBE_FAILED for unexpected errors', async () => {
      await processor.onFailed(job(3, 3), new Error('boom'));

      expect(repo.update).toHaveBeenCalledWith(expect.anything(), {
        status: 'error',
        error_reason: 'MEDIA_PROBE_FAILED',
      });
    });

    it('should ignore events without a job', async () => {
      await processor.onFailed(undefined, new Error('x'));

      expect(repo.update).not.toHaveBeenCalled();
    });
  });
});
