import { ApiProperty } from '@nestjs/swagger';
import { Video, VideoStatus, VideoVisibility } from '../entities/video.entity';
import { SignedUrlResponseDto } from './signed-url-response.dto';

export class VideoResponseDto {
  publicId: string;
  title: string;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  @ApiProperty({ enum: VideoStatus })
  status: VideoStatus;
  @ApiProperty({ nullable: true, type: String })
  errorReason: string | null;
  @ApiProperty({ nullable: true, type: Number })
  durationSeconds: number | null;
  @ApiProperty({ nullable: true, type: Number })
  width: number | null;
  @ApiProperty({ nullable: true, type: Number })
  height: number | null;
  @ApiProperty({ nullable: true, type: String })
  videoCodec: string | null;
  @ApiProperty({ nullable: true, type: String })
  audioCodec: string | null;
  @ApiProperty({ nullable: true, type: Number })
  bitRate: number | null;
  @ApiProperty({ nullable: true, type: SignedUrlResponseDto })
  thumbnail: SignedUrlResponseDto | null;
  @ApiProperty({ nullable: true, type: String })
  description: string | null;
  @ApiProperty({ nullable: true, type: String })
  categoryId: string | null;
  @ApiProperty({ enum: VideoVisibility })
  visibility: VideoVisibility;
  @ApiProperty({ nullable: true, type: String })
  publishedAt: string | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
}

export function toVideoResponse(
  video: Video,
  thumbnail: SignedUrlResponseDto | null,
): VideoResponseDto {
  return {
    publicId: video.public_id,
    title: video.title,
    originalFilename: video.original_filename,
    contentType: video.content_type,
    sizeBytes: video.size_bytes,
    status: video.status,
    errorReason: video.error_reason,
    durationSeconds: video.duration_seconds,
    width: video.width,
    height: video.height,
    videoCodec: video.video_codec,
    audioCodec: video.audio_codec,
    bitRate: video.bit_rate,
    thumbnail,
    description: video.description,
    categoryId: video.category_id,
    visibility: video.visibility,
    publishedAt: video.published_at ? video.published_at.toISOString() : null,
    viewCount: video.view_count,
    likeCount: video.like_count,
    commentCount: video.comment_count,
    createdAt: video.created_at.toISOString(),
    updatedAt: video.updated_at.toISOString(),
  };
}
