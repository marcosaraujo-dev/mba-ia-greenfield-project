import { Test } from '@nestjs/testing';
import { MediaModule } from './media.module';
import { MediaProbeService } from './media-probe.service';
import { ThumbnailService } from './thumbnail.service';

describe('MediaModule', () => {
  it('should compile and expose both services', async () => {
    const module = await Test.createTestingModule({
      imports: [MediaModule],
    }).compile();

    expect(module.get(MediaProbeService)).toBeDefined();
    expect(module.get(ThumbnailService)).toBeDefined();
    await module.close();
  });
});
