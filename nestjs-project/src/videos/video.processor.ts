import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { MediaProbeService } from '../media/media-probe.service';
import type { MediaMetadata } from '../media/media-probe.service';
import { MediaProcessingError } from '../media/media-processing.error';
import { ThumbnailService } from '../media/thumbnail.service';
import { StorageService } from '../storage/storage.service';
import { Video, VideoStatus } from './entities/video.entity';
import { VIDEO_PROCESSING_QUEUE } from './video-processing.constants';

const READ_URL_EXPIRATION_SECONDS = 3600;
const THUMBNAIL_CONTENT_TYPE = 'image/jpeg';

export interface ProcessVideoPayload {
  videoId: string;
}

@Processor(VIDEO_PROCESSING_QUEUE)
export class VideoProcessor extends WorkerHost {
  private readonly logger = new Logger(VideoProcessor.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    private readonly probe: MediaProbeService,
    private readonly thumbnails: ThumbnailService,
  ) {
    super();
  }

  async process(job: Job<ProcessVideoPayload>): Promise<void> {
    const video = await this.videos.findOneBy({ id: job.data.videoId });
    if (!video) return;
    if (
      video.status === VideoStatus.READY ||
      video.status === VideoStatus.ERROR
    ) {
      return;
    }
    if (video.status === VideoStatus.DRAFT) {
      // o job pode chegar antes da transição draft → processing do complete
      throw new Error(`Video ${video.id} is still draft`);
    }

    const url = await this.readUrl(video);
    const metadata = await this.probe.probe(url);
    const thumbnailKey = await this.storeThumbnail(video, url, metadata);

    await this.videos.update(
      { id: video.id },
      {
        status: VideoStatus.READY,
        error_reason: null,
        thumbnail_key: thumbnailKey,
        duration_seconds: metadata.durationSeconds,
        width: metadata.width,
        height: metadata.height,
        video_codec: metadata.videoCodec,
        audio_codec: metadata.audioCodec,
        bit_rate: metadata.bitRate,
      },
    );
  }

  @OnWorkerEvent('failed')
  async onFailed(
    job: Job<ProcessVideoPayload> | undefined,
    error: Error,
  ): Promise<void> {
    if (!job) return;
    const maxAttempts = job.opts.attempts ?? 1;
    if (job.attemptsMade < maxAttempts) return;

    const reason =
      error instanceof MediaProcessingError
        ? error.reason
        : 'MEDIA_PROBE_FAILED';
    this.logger.error(
      `Video ${job.data.videoId} failed after ${job.attemptsMade} attempts: ${reason}`,
    );
    await this.videos.update(
      { id: job.data.videoId, status: VideoStatus.PROCESSING },
      { status: VideoStatus.ERROR, error_reason: reason },
    );
  }

  private async readUrl(video: Video): Promise<string> {
    try {
      return await this.storage.getInternalGetUrl(
        video.storage_key,
        READ_URL_EXPIRATION_SECONDS,
      );
    } catch (error) {
      throw new MediaProcessingError('MEDIA_PROBE_FAILED', String(error));
    }
  }

  private async storeThumbnail(
    video: Video,
    url: string,
    metadata: MediaMetadata,
  ): Promise<string> {
    const jpeg = await this.thumbnails.generate(url, metadata.durationSeconds);
    const key = `videos/${video.id}/thumbnail.jpg`;
    try {
      await this.storage.putObject(key, jpeg, THUMBNAIL_CONTENT_TYPE);
    } catch (error) {
      throw new MediaProcessingError('THUMBNAIL_FAILED', String(error));
    }
    return key;
  }
}
