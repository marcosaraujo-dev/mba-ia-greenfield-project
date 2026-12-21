import { randomUUID } from 'node:crypto';
import { parse } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { ConfigType } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { isPgUniqueViolationOnColumn } from '../common/database/pg-errors.util';
import {
  ChannelNotFoundException,
  VideoFileTooLargeException,
  VideoEnqueueFailedException,
  VideoInvalidPartNumberException,
  VideoNotFoundException,
  VideoNotReadyException,
  VideoSizeMismatchException,
  VideoUploadIncompleteException,
  VideoUploadNotActiveException,
} from '../common/exceptions/domain.exception';
import videosConfig from '../config/videos.config';
import {
  isNoSuchUpload,
  isObjectNotFound,
  StorageService,
} from '../storage/storage.service';
import {
  PROCESS_VIDEO_JOB,
  processVideoJobId,
  VIDEO_PROCESSING_QUEUE,
} from './video-processing.constants';
import { buildAttachmentDisposition } from './content-disposition.util';
import { SignedUrlResponseDto } from './dto/signed-url-response.dto';
import { toVideoResponse, VideoResponseDto } from './dto/video-response.dto';
import { InitiateUploadDto } from './dto/initiate-upload.dto';
import { PartUrlsDto } from './dto/part-urls.dto';
import { Video, VideoStatus } from './entities/video.entity';
import { generatePublicId } from './public-id.util';

const PUBLIC_ID_COLUMN = 'public_id';
const MAX_PUBLIC_ID_RETRIES = 5;
const MAX_TITLE_LENGTH = 255;
const ENQUEUE_TIMEOUT_MS = 5000;
const SIZE_MISMATCH_REASON = 'SIZE_MISMATCH';

export interface UploadState extends InitiateUploadResult {
  uploadedParts: Array<{ partNumber: number; size: number }>;
}

export interface PartUrlsResult {
  urls: Array<{ partNumber: number; url: string }>;
  expiresAt: string;
}

export interface InitiateUploadResult {
  publicId: string;
  status: VideoStatus;
  partSize: number;
  totalParts: number;
}

@Injectable()
export class VideosService {
  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    @InjectRepository(Channel) private readonly channels: Repository<Channel>,
    private readonly storage: StorageService,
    @Inject(videosConfig.KEY)
    private readonly config: ConfigType<typeof videosConfig>,
    @InjectQueue(VIDEO_PROCESSING_QUEUE) private readonly queue: Queue,
  ) {}

  /**
   * Retorna o vídeo se o canal dono pertence ao usuário. Vídeo inexistente e
   * vídeo de terceiros são indistinguíveis (404) para não vazar existência.
   */
  async findOwnedVideo(publicId: string, userId: string): Promise<Video> {
    const video = await this.videos.findOne({
      where: { public_id: publicId },
      relations: { channel: true },
    });
    if (!video || video.channel.user_id !== userId) {
      throw new VideoNotFoundException();
    }
    return video;
  }

  async initiateUpload(
    userId: string,
    dto: InitiateUploadDto,
  ): Promise<InitiateUploadResult> {
    const channel = await this.channels.findOne({ where: { user_id: userId } });
    if (!channel) throw new ChannelNotFoundException();
    if (dto.sizeBytes > this.config.maxSizeBytes) {
      throw new VideoFileTooLargeException();
    }

    const draft = await this.createDraft(channel.id, dto);
    try {
      draft.upload_id = await this.storage.createMultipartUpload(
        draft.storage_key,
        dto.contentType,
      );
      await this.videos.update(
        { id: draft.id },
        { upload_id: draft.upload_id },
      );
    } catch (error) {
      await this.discardDraft(draft);
      throw error;
    }

    return {
      publicId: draft.public_id,
      status: draft.status,
      partSize: this.config.partSizeBytes,
      totalParts: Math.ceil(dto.sizeBytes / this.config.partSizeBytes),
    };
  }

  /** Remove o rascunho e o multipart já aberto (se houver), sem mascarar o erro original. */
  private async discardDraft(draft: Video): Promise<void> {
    if (draft.upload_id) {
      await this.storage
        .abortMultipartUpload(draft.storage_key, draft.upload_id)
        .catch(() => undefined);
    }
    await this.videos.delete({ id: draft.id });
  }

  async getUploadState(userId: string, publicId: string): Promise<UploadState> {
    const video = await this.findActiveDraft(publicId, userId);
    let parts: Array<{ partNumber: number; size: number }>;
    try {
      parts = await this.storage.listParts(
        video.storage_key,
        video.upload_id as string,
      );
    } catch (error) {
      // multipart já concluído numa tentativa de complete que não gravou o status
      if (isNoSuchUpload(error)) throw new VideoUploadNotActiveException();
      throw error;
    }
    return {
      ...this.uploadPlan(video),
      uploadedParts: parts
        .map(({ partNumber, size }) => ({ partNumber, size }))
        .sort((a, b) => a.partNumber - b.partNumber),
    };
  }

  async createPartUrls(
    userId: string,
    publicId: string,
    dto: PartUrlsDto,
  ): Promise<PartUrlsResult> {
    const video = await this.findActiveDraft(publicId, userId);
    const { totalParts } = this.uploadPlan(video);
    if (dto.partNumbers.some((n) => n > totalParts)) {
      throw new VideoInvalidPartNumberException();
    }
    const { urlExpirationSeconds } = this.config;
    const urls = await Promise.all(
      dto.partNumbers.map(async (partNumber) => ({
        partNumber,
        url: await this.storage.getPresignedUploadPartUrl(
          video.storage_key,
          video.upload_id as string,
          partNumber,
          urlExpirationSeconds,
        ),
      })),
    );
    return {
      urls,
      expiresAt: new Date(
        Date.now() + urlExpirationSeconds * 1000,
      ).toISOString(),
    };
  }

  async abortUpload(userId: string, publicId: string): Promise<void> {
    const video = await this.findActiveDraft(publicId, userId);
    try {
      await this.storage.abortMultipartUpload(
        video.storage_key,
        video.upload_id as string,
      );
    } catch (error) {
      if (!isNoSuchUpload(error)) throw error;
    }
    await this.videos.delete({ id: video.id });
  }

  async getVideo(userId: string, publicId: string): Promise<VideoResponseDto> {
    const video = await this.findOwnedVideo(publicId, userId);
    const thumbnail = video.thumbnail_key
      ? await this.signedGetUrl(video.thumbnail_key)
      : null;
    return toVideoResponse(video, thumbnail);
  }

  async getStreamUrl(
    userId: string,
    publicId: string,
  ): Promise<SignedUrlResponseDto> {
    const video = await this.findReadyVideo(publicId, userId);
    return this.signedGetUrl(video.storage_key);
  }

  async getDownloadUrl(
    userId: string,
    publicId: string,
  ): Promise<SignedUrlResponseDto> {
    const video = await this.findReadyVideo(publicId, userId);
    return this.signedGetUrl(
      video.storage_key,
      buildAttachmentDisposition(video.original_filename),
    );
  }

  private async findReadyVideo(
    publicId: string,
    userId: string,
  ): Promise<Video> {
    const video = await this.findOwnedVideo(publicId, userId);
    if (video.status !== VideoStatus.READY) throw new VideoNotReadyException();
    return video;
  }

  private async signedGetUrl(
    key: string,
    contentDisposition?: string,
  ): Promise<SignedUrlResponseDto> {
    const { urlExpirationSeconds } = this.config;
    const url = await this.storage.getPresignedGetUrl(
      key,
      urlExpirationSeconds,
      contentDisposition,
    );
    return {
      url,
      expiresAt: new Date(
        Date.now() + urlExpirationSeconds * 1000,
      ).toISOString(),
    };
  }

  async completeUpload(
    userId: string,
    publicId: string,
  ): Promise<{ publicId: string; status: VideoStatus }> {
    const video = await this.findActiveDraft(publicId, userId);
    await this.finishMultipart(video);
    await this.verifyStoredSize(video);
    // PROCESSING antes do job: o worker nunca vê o vídeo ainda em DRAFT
    await this.videos.update(
      { id: video.id },
      { status: VideoStatus.PROCESSING },
    );
    try {
      await this.enqueueProcessing(video.id);
    } catch (error) {
      await this.videos.update({ id: video.id }, { status: VideoStatus.DRAFT });
      throw error;
    }
    await this.videos.update({ id: video.id }, { upload_id: null });
    return { publicId: video.public_id, status: VideoStatus.PROCESSING };
  }

  /** Confere as partes e conclui o multipart; retomável se já concluído. */
  private async finishMultipart(video: Video): Promise<void> {
    const uploadId = video.upload_id as string;
    try {
      const parts = await this.storage.listParts(video.storage_key, uploadId);
      this.assertPartsCoverUpload(video, parts);
      await this.storage.completeMultipartUpload(
        video.storage_key,
        uploadId,
        parts,
      );
    } catch (error) {
      // upload já concluído numa tentativa anterior: segue com o objeto existente
      if (!isNoSuchUpload(error)) throw error;
    }
  }

  private assertPartsCoverUpload(
    video: Video,
    parts: Array<{ partNumber: number; size: number }>,
  ): void {
    const { totalParts, partSize } = this.uploadPlan(video);
    const sizes = new Map(parts.map((p) => [p.partNumber, p.size]));
    const lastSize = video.size_bytes - partSize * (totalParts - 1);
    const covered =
      sizes.size === totalParts &&
      Array.from({ length: totalParts }, (_, i) => i + 1).every(
        (n) => sizes.get(n) === (n < totalParts ? partSize : lastSize),
      );
    if (!covered) throw new VideoUploadIncompleteException();
  }

  private async verifyStoredSize(video: Video): Promise<void> {
    let contentLength: number;
    try {
      ({ contentLength } = await this.storage.headObject(video.storage_key));
    } catch (error) {
      if (isObjectNotFound(error)) throw new VideoUploadIncompleteException();
      throw error;
    }
    if (contentLength === video.size_bytes) return;
    await this.videos.update(
      { id: video.id },
      {
        status: VideoStatus.ERROR,
        error_reason: SIZE_MISMATCH_REASON,
        upload_id: null,
      },
    );
    throw new VideoSizeMismatchException();
  }

  private async enqueueProcessing(videoId: string): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('enqueue timeout')),
        ENQUEUE_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([
        this.queue.add(
          PROCESS_VIDEO_JOB,
          { videoId },
          { jobId: processVideoJobId(videoId) },
        ),
        timeout,
      ]);
    } catch {
      throw new VideoEnqueueFailedException();
    } finally {
      clearTimeout(timer);
    }
  }

  private async findActiveDraft(
    publicId: string,
    userId: string,
  ): Promise<Video> {
    const video = await this.findOwnedVideo(publicId, userId);
    if (video.status !== VideoStatus.DRAFT) {
      throw new VideoUploadNotActiveException();
    }
    return video;
  }

  private uploadPlan(video: Video): InitiateUploadResult {
    return {
      publicId: video.public_id,
      status: video.status,
      partSize: this.config.partSizeBytes,
      totalParts: Math.ceil(video.size_bytes / this.config.partSizeBytes),
    };
  }

  private async createDraft(
    channelId: string,
    dto: InitiateUploadDto,
  ): Promise<Video> {
    const id = randomUUID();
    for (let attempt = 0; attempt <= MAX_PUBLIC_ID_RETRIES; attempt++) {
      try {
        return await this.videos.save(
          this.videos.create({
            id,
            public_id: generatePublicId(),
            channel_id: channelId,
            title: this.titleFrom(dto.filename),
            original_filename: dto.filename,
            content_type: dto.contentType,
            size_bytes: dto.sizeBytes,
            status: VideoStatus.DRAFT,
            storage_key: `videos/${id}/original`,
          }),
        );
      } catch (error) {
        if (!isPgUniqueViolationOnColumn(error, PUBLIC_ID_COLUMN)) throw error;
      }
    }
    throw new Error(
      'public_id conflict could not be resolved after max retries',
    );
  }

  private titleFrom(filename: string): string {
    const name = parse(filename).name || filename;
    return name.slice(0, MAX_TITLE_LENGTH);
  }
}
