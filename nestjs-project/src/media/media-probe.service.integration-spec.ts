import { createMediaFixtures } from '../test/media-fixtures';
import type { MediaFixtures } from '../test/media-fixtures';
import { MediaProbeService } from './media-probe.service';
import { MediaProcessingError } from './media-processing.error';

describe('MediaProbeService (ffprobe real)', () => {
  const service = new MediaProbeService();
  let fixtures: MediaFixtures;

  beforeAll(async () => {
    fixtures = await createMediaFixtures();
  }, 60000);

  afterAll(async () => {
    await fixtures.cleanup();
  });

  it('should extract metadata from an mp4 with audio', async () => {
    const meta = await service.probe(fixtures.videoWithAudio);

    expect(meta.durationSeconds).toBeGreaterThan(2.5);
    expect(meta.durationSeconds).toBeLessThan(3.6);
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(240);
    expect(meta.videoCodec).toBe('h264');
    expect(meta.audioCodec).toBe('aac');
    expect(meta.bitRate).toBeGreaterThan(0);
  });

  it('should return audioCodec null for a video without audio', async () => {
    const meta = await service.probe(fixtures.videoWithoutAudio);

    expect(meta.audioCodec).toBeNull();
    expect(meta.videoCodec).toBe('h264');
  });

  it('should throw MEDIA_PROBE_FAILED for a non-media file', async () => {
    await expect(service.probe(fixtures.notMedia)).rejects.toMatchObject({
      name: 'MediaProcessingError',
      reason: 'MEDIA_PROBE_FAILED',
    });
  });

  it('should throw NO_VIDEO_STREAM for an audio-only file', async () => {
    const promise = service.probe(fixtures.audioOnly);

    await expect(promise).rejects.toBeInstanceOf(MediaProcessingError);
    await expect(promise).rejects.toMatchObject({ reason: 'NO_VIDEO_STREAM' });
  });
});
