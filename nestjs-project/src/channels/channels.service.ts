import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ChannelNotFoundException,
  NicknameAlreadyTakenException,
} from '../common/exceptions/domain.exception';
import { isPgUniqueViolationOnColumn } from '../common/database/pg-errors.util';
import { appendRandomSuffix, sanitizeNickname } from './nickname.util';
import { ChannelDetailDto, toChannelDetail } from './dto/channel-detail.dto';
import { UpdateChannelDto } from './dto/update-channel.dto';
import { Channel } from './entities/channel.entity';

const NICKNAME_COLUMN = 'nickname';
const MAX_RETRIES = 5;

@Injectable()
export class ChannelsService {
  constructor(private readonly dataSource: DataSource) {}

  async createChannel(userId: string, email: string): Promise<Channel> {
    const baseNickname = sanitizeNickname(email.split('@')[0]);

    return this.dataSource.transaction(async (manager) => {
      let nickname = baseNickname;

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        const existing = await manager.findOne(Channel, {
          where: { nickname },
        });
        if (existing) {
          nickname = appendRandomSuffix(baseNickname);
          continue;
        }

        try {
          return await manager.save(
            manager.create(Channel, {
              name: baseNickname,
              nickname,
              user_id: userId,
            }),
          );
        } catch (err) {
          if (isPgUniqueViolationOnColumn(err, NICKNAME_COLUMN)) {
            // Concurrent insert between pre-check and save — retry with new suffix
            nickname = appendRandomSuffix(baseNickname);
          } else {
            throw err;
          }
        }
      }

      throw new Error(
        'Nickname conflict could not be resolved after max retries',
      );
    });
  }

  async updateChannel(
    userId: string,
    dto: UpdateChannelDto,
  ): Promise<ChannelDetailDto> {
    const repository = this.dataSource.getRepository(Channel);
    const channel = await repository.findOne({ where: { user_id: userId } });
    if (!channel) throw new ChannelNotFoundException();

    if (dto.nickname !== undefined && dto.nickname !== channel.nickname) {
      await this.assertNicknameFree(dto.nickname);
      channel.nickname = dto.nickname;
    }
    if (dto.name !== undefined) channel.name = dto.name;
    if (dto.description !== undefined) channel.description = dto.description;

    try {
      return toChannelDetail(await repository.save(channel));
    } catch (err) {
      if (isPgUniqueViolationOnColumn(err, NICKNAME_COLUMN)) {
        throw new NicknameAlreadyTakenException();
      }
      throw err;
    }
  }

  async findByNickname(nickname: string): Promise<ChannelDetailDto> {
    return toChannelDetail(await this.findEntityByNickname(nickname));
  }

  async findEntityByNickname(nickname: string): Promise<Channel> {
    const channel = await this.dataSource
      .getRepository(Channel)
      .findOne({ where: { nickname } });
    if (!channel) throw new ChannelNotFoundException();
    return channel;
  }

  private async assertNicknameFree(nickname: string): Promise<void> {
    const taken = await this.dataSource
      .getRepository(Channel)
      .exists({ where: { nickname } });
    if (taken) throw new NicknameAlreadyTakenException();
  }
}
