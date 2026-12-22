import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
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
import { Public } from '../auth/decorators/public.decorator';
import { PaginationQueryDto } from '../common/pagination/pagination-query.dto';
import type { Paginated } from '../common/pagination/pagination.util';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { PublicVideoDto } from '../videos/dto/public-video.dto';
import { VideosService } from '../videos/videos.service';
import { ChannelsService } from './channels.service';
import { ChannelDetailDto } from './dto/channel-detail.dto';
import { UpdateChannelDto } from './dto/update-channel.dto';

@ApiTags('channels')
@SkipThrottle({ default: true })
@Controller('channels')
export class ChannelsController {
  constructor(
    private readonly channelsService: ChannelsService,
    private readonly videosService: VideosService,
  ) {}

  @Patch('me')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Edit the own channel',
    description:
      'Partial update of nickname, name and description. The previous nickname is released immediately.',
  })
  @ApiBody({ type: UpdateChannelDto })
  @ApiResponse({ status: 200, type: ChannelDetailDto })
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
    status: 404,
    description: 'CHANNEL_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 409,
    description: 'NICKNAME_ALREADY_TAKEN',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  updateMyChannel(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateChannelDto,
  ): Promise<ChannelDetailDto> {
    return this.channelsService.updateChannel(user.sub, dto);
  }

  @Public()
  @Get(':nickname')
  @ApiOperation({
    summary: 'Public channel page',
    description:
      'Anonymous. Exposes nickname, name, description, createdAt and updatedAt.',
  })
  @ApiResponse({ status: 200, type: ChannelDetailDto })
  @ApiResponse({
    status: 404,
    description: 'CHANNEL_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  getChannel(@Param('nickname') nickname: string): Promise<ChannelDetailDto> {
    return this.channelsService.findByNickname(nickname);
  }

  @Public()
  @Get(':nickname/videos')
  @ApiOperation({
    summary: 'Public videos of a channel',
    description:
      'Anonymous. Only published, public and ready videos, newest first.',
  })
  @ApiExtraModels(PublicVideoDto)
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['items', 'total', 'page', 'pageSize'],
      properties: {
        items: {
          type: 'array',
          items: { $ref: getSchemaPath(PublicVideoDto) },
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
    status: 404,
    description: 'CHANNEL_NOT_FOUND',
    type: ApiErrorEnvelope,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  async listChannelVideos(
    @Param('nickname') nickname: string,
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<PublicVideoDto>> {
    const channel = await this.channelsService.findEntityByNickname(nickname);
    return this.videosService.listPublicVideos(channel.id, query);
  }
}
