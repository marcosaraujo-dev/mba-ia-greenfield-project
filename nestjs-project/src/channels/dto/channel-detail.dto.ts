import { ApiProperty } from '@nestjs/swagger';
import type { Channel } from '../entities/channel.entity';

export class ChannelDetailDto {
  nickname: string;
  name: string;
  @ApiProperty({ nullable: true, type: String })
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toChannelDetail(channel: Channel): ChannelDetailDto {
  return {
    nickname: channel.nickname,
    name: channel.name,
    description: channel.description,
    createdAt: channel.created_at.toISOString(),
    updatedAt: channel.updated_at.toISOString(),
  };
}
