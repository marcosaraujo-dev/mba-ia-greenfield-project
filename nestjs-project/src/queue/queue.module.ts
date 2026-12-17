import { Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { ConfigType } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import IORedis from 'ioredis';
import redisConfig from '../config/redis.config';
import { VIDEO_PROCESSING_QUEUE } from '../videos/video-processing.constants';

const MAX_ATTEMPTS = 3;
const BACKOFF_DELAY_MS = 5000;
const REDIS_CONNECTION = Symbol('REDIS_CONNECTION');

/**
 * O BullMQ não consegue carregar o `ioredis` por conta própria em ambiente
 * CommonJS/Jest; por isso o cliente é construído aqui e injetado.
 */
@Module({
  imports: [ConfigModule.forFeature(redisConfig)],
  providers: [
    {
      provide: REDIS_CONNECTION,
      inject: [redisConfig.KEY],
      useFactory: (cfg: ConfigType<typeof redisConfig>) =>
        new IORedis({
          host: cfg.host,
          port: cfg.port,
          maxRetriesPerRequest: null,
        }),
    },
  ],
  exports: [REDIS_CONNECTION],
})
class RedisConnectionModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CONNECTION) private readonly redis: IORedis) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }
}

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [RedisConnectionModule],
      inject: [REDIS_CONNECTION],
      useFactory: (connection: IORedis) => ({ connection }),
    }),
    BullModule.registerQueue({
      name: VIDEO_PROCESSING_QUEUE,
      defaultJobOptions: {
        attempts: MAX_ATTEMPTS,
        backoff: { type: 'exponential', delay: BACKOFF_DELAY_MS },
      },
    }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
