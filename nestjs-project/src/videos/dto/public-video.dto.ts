import { ApiProperty } from '@nestjs/swagger';
import type { Video } from '../entities/video.entity';
import { SignedUrlResponseDto } from './signed-url-response.dto';

export class PublicVideoDto {
  publicId: string;
  title: string;
  @ApiProperty({ nullable: true, type: SignedUrlResponseDto })
  thumbnail: SignedUrlResponseDto | null;
  @ApiProperty({ nullable: true, type: Number })
  durationSeconds: number | null;
  viewCount: number;
  publishedAt: string;
}

export function toPublicVideo(
  video: Video,
  thumbnail: SignedUrlResponseDto | null,
): PublicVideoDto {
  return {
    publicId: video.public_id,
    title: video.title,
    thumbnail,
    durationSeconds: video.duration_seconds,
    viewCount: video.view_count,
    publishedAt: (video.published_at as Date).toISOString(),
  };
}
