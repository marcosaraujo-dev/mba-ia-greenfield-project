import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
  MaxFileSizeValidator,
  ParseFilePipe,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { InitiateUploadDto } from './dto/initiate-upload.dto';
import { SignedUrlResponseDto } from './dto/signed-url-response.dto';
import { VideoResponseDto } from './dto/video-response.dto';
import { PartUrlsDto } from './dto/part-urls.dto';
import { PanelQueryDto } from './dto/panel-query.dto';
import { PanelVideoDto } from './dto/panel-video.dto';
import { UpdateVideoDto } from './dto/update-video.dto';
import type { Paginated } from '../common/pagination/pagination.util';
import { VideosService } from './videos.service';
import { THUMBNAIL_MAX_BYTES } from './videos.constants';
import { ThumbnailFileValidator } from './thumbnail-file.validator';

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

  @Get()
  @ApiOperation({
    summary: 'List the videos of the own channel (management panel)',
    description:
      'Owner-scoped, every status, paginated. `status` is the derived panel label (draft, processing, published, error).',
  })
  @ApiExtraModels(PanelVideoDto)
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['items', 'total', 'page', 'pageSize'],
      properties: {
        items: {
          type: 'array',
          items: { $ref: getSchemaPath(PanelVideoDto) },
        },
        total: { type: 'integer' },
        page: { type: 'integer' },
        pageSize: { type: 'integer' },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'VALIDATION_ERROR',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  listOwnVideos(
    @CurrentUser() user: JwtPayload,
    @Query() query: PanelQueryDto,
  ): Promise<Paginated<PanelVideoDto>> {
    return this.videosService.listOwnVideos(user.sub, query);
  }

  @Patch(':publicId')
  @ApiOperation({
    summary: 'Edit video information',
    description:
      'Owner-only partial update of title, description, category and visibility. Only the properties sent change; `null` clears description and category.',
  })
  @ApiBody({ type: UpdateVideoDto })
  @ApiResponse({ status: 200, type: VideoResponseDto })
  @ApiResponse({
    status: 400,
    description: 'VALIDATION_ERROR or CATEGORY_NOT_FOUND',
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
    status: 422,
    description: 'VIDEO_CATEGORY_REQUIRED',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  updateVideo(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @Body() dto: UpdateVideoDto,
  ): Promise<VideoResponseDto> {
    return this.videosService.updateVideo(user.sub, publicId, dto);
  }

  @Post(':publicId/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Publish a video',
    description:
      'Owner-only. Requires status ready and a category; sets publishedAt.',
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
    status: 409,
    description: 'VIDEO_NOT_READY or VIDEO_ALREADY_PUBLISHED',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 422,
    description: 'VIDEO_CATEGORY_REQUIRED',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  publishVideo(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoResponseDto> {
    return this.videosService.publishVideo(user.sub, publicId);
  }

  @Post(':publicId/unpublish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Unpublish a video',
    description: 'Owner-only. Returns a published video to draft.',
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
    status: 409,
    description: 'VIDEO_NOT_PUBLISHED',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  unpublishVideo(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoResponseDto> {
    return this.videosService.unpublishVideo(user.sub, publicId);
  }

  @Put(':publicId/thumbnail')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: THUMBNAIL_MAX_BYTES } }),
  )
  @ApiOperation({
    summary: 'Replace the custom thumbnail',
    description:
      'Owner-only multipart upload of a JPEG, PNG or WebP image (max 2 MiB, detected by magic number). The generated thumbnail stays as fallback.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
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
    status: 413,
    description: 'Thumbnail larger than 2 MiB',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 422,
    description: 'Missing file or type not JPEG, PNG or WebP',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  replaceThumbnail(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: THUMBNAIL_MAX_BYTES }),
          new ThumbnailFileValidator(),
        ],
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
    )
    file: Express.Multer.File,
  ): Promise<VideoResponseDto> {
    return this.videosService.replaceThumbnail(user.sub, publicId, file);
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
