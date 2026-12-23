import { ApiProperty } from '@nestjs/swagger';
import { Video, VideoVisibility } from '../entities/video.entity';
import { PANEL_STATUSES, toPanelStatus } from '../video-panel-status.util';
import type { PanelStatus } from '../video-panel-status.util';
import { SignedUrlResponseDto } from './signed-url-response.dto';

export class PanelVideoDto {
  publicId: string;
  title: string;
  @ApiProperty({ enum: PANEL_STATUSES })
  status: PanelStatus;
  @ApiProperty({ enum: VideoVisibility })
  visibility: VideoVisibility;
  @ApiProperty({ nullable: true, type: SignedUrlResponseDto })
  thumbnail: SignedUrlResponseDto | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  @ApiProperty({ nullable: true, type: String })
  publishedAt: string | null;
  createdAt: string;
}

export function toPanelVideo(
  video: Video,
  thumbnail: SignedUrlResponseDto | null,
): PanelVideoDto {
  return {
    publicId: video.public_id,
    title: video.title,
    status: toPanelStatus(video),
    visibility: video.visibility,
    thumbnail,
    viewCount: video.view_count,
    likeCount: video.like_count,
    commentCount: video.comment_count,
    publishedAt: video.published_at ? video.published_at.toISOString() : null,
    createdAt: video.created_at.toISOString(),
  };
}
