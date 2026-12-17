import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { InitiateUploadDto } from './dto/initiate-upload.dto';
import { SignedUrlResponseDto } from './dto/signed-url-response.dto';
import { VideoResponseDto } from './dto/video-response.dto';
import { PartUrlsDto } from './dto/part-urls.dto';
import { VideosService } from './videos.service';

@ApiTags('videos')
@ApiBearerAuth('access-token')
@SkipThrottle({ default: true })
@Controller('videos')
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Initiate a multipart video upload',
    description:
      'Creates a draft video in the user channel, opens the multipart upload in storage and returns the upload plan.',
  })
  @ApiResponse({ status: 201, description: 'Upload initiated' })
  @ApiResponse({
    status: 400,
    description: 'Validation error',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'CHANNEL_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 413,
    description: 'VIDEO_FILE_TOO_LARGE',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  initiateUpload(
    @CurrentUser() user: JwtPayload,
    @Body() dto: InitiateUploadDto,
  ) {
    return this.videosService.initiateUpload(user.sub, dto);
  }

  @Get(':publicId/upload')
  @ApiOperation({
    summary: 'Get the upload state',
    description: 'Lists the parts already stored so the client can resume.',
  })
  @ApiResponse({ status: 200, description: 'Upload state' })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 409,
    description: 'VIDEO_UPLOAD_NOT_ACTIVE',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  getUploadState(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ) {
    return this.videosService.getUploadState(user.sub, publicId);
  }

  @Post(':publicId/upload/part-urls')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Presign upload part URLs',
    description:
      'Returns presigned PUT URLs to send parts directly to storage.',
  })
  @ApiResponse({ status: 200, description: 'Presigned URLs' })
  @ApiResponse({
    status: 400,
    description: 'Validation error or VIDEO_INVALID_PART_NUMBER',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 409,
    description: 'VIDEO_UPLOAD_NOT_ACTIVE',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  createPartUrls(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: PartUrlsDto,
  ) {
    return this.videosService.createPartUrls(user.sub, publicId, dto);
  }

  @Post(':publicId/upload/complete')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Complete the upload and enqueue processing',
    description:
      'Completes the multipart upload, verifies the size and enqueues the processing job.',
  })
  @ApiResponse({ status: 202, description: 'Processing enqueued' })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 409,
    description: 'VIDEO_UPLOAD_NOT_ACTIVE or VIDEO_UPLOAD_INCOMPLETE',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 422,
    description: 'VIDEO_SIZE_MISMATCH',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 503,
    description: 'VIDEO_ENQUEUE_FAILED',
    type: ApiErrorEnvelope,
  })
  completeUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ) {
    return this.videosService.completeUpload(user.sub, publicId);
  }

  @Delete(':publicId/upload')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Abort the upload',
    description: 'Aborts the multipart upload and removes the draft video.',
  })
  @ApiResponse({ status: 204, description: 'Upload aborted' })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 409,
    description: 'VIDEO_UPLOAD_NOT_ACTIVE',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  abortUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<void> {
    return this.videosService.abortUpload(user.sub, publicId);
  }

  @Get(':publicId')
  @ApiOperation({
    summary: 'Get video metadata and status',
    description: 'Owner-only. Poll while the status is processing.',
  })
  @ApiResponse({ status: 200, type: VideoResponseDto })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  getVideo(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoResponseDto> {
    return this.videosService.getVideo(user.sub, publicId);
  }

  @Get(':publicId/stream')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get a presigned playback URL',
    description: 'The storage serves the bytes with Range support.',
  })
  @ApiResponse({ status: 200, type: SignedUrlResponseDto })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 409,
    description: 'VIDEO_NOT_READY',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  getStreamUrl(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<SignedUrlResponseDto> {
    return this.videosService.getStreamUrl(user.sub, publicId);
  }

  @Get(':publicId/download')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get a presigned download URL',
    description: 'The URL answers with Content-Disposition: attachment.',
  })
  @ApiResponse({ status: 200, type: SignedUrlResponseDto })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 409,
    description: 'VIDEO_NOT_READY',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  getDownloadUrl(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<SignedUrlResponseDto> {
    return this.videosService.getDownloadUrl(user.sub, publicId);
  }
}
