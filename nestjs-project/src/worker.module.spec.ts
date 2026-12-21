import { Test } from '@nestjs/testing';
import { VideoProcessor } from './videos/video.processor';
import { WorkerModule } from './worker.module';

describe('WorkerModule', () => {
  it('should compile and register the VideoProcessor', async () => {
    const module = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();

    expect(module.get(VideoProcessor)).toBeDefined();
    await module.close();
  }, 30000);
});
