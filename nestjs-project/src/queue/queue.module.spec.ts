import { ConfigModule } from '@nestjs/config';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import redisConfig from '../config/redis.config';
import { VIDEO_PROCESSING_QUEUE } from '../videos/video-processing.constants';
import { QueueModule } from './queue.module';

describe('QueueModule', () => {
  it('should compile and register the video-processing queue', async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [redisConfig],
          ignoreEnvFile: true,
        }),
        QueueModule,
      ],
    }).compile();

    expect(module.get(getQueueToken(VIDEO_PROCESSING_QUEUE))).toBeDefined();
    await module.close();
  });
});
