import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createMediaFixtures } from '../test/media-fixtures';
import type { MediaFixtures } from '../test/media-fixtures';
import { ThumbnailService } from './thumbnail.service';

const JPEG_MAGIC = [0xff, 0xd8, 0xff];

/** Lê a largura de um JPEG a partir do marcador SOF. */
function jpegWidth(buf: Buffer): number {
  let i = 2;
  while (i < buf.length) {
    const marker = buf[i + 1];
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return buf.readUInt16BE(i + 7);
    i += 2 + length;
  }
  return -1;
}

describe('ThumbnailService (ffmpeg real)', () => {
  const service = new ThumbnailService();
  let fixtures: MediaFixtures;

  beforeAll(async () => {
    fixtures = await createMediaFixtures();
  }, 60000);

  afterAll(async () => {
    await fixtures.cleanup();
  });

  it('should generate a JPEG no wider than 640px for a 3s video', async () => {
    const jpeg = await service.generate(fixtures.videoWithAudio, 3);

    expect([...jpeg.subarray(0, 3)]).toEqual(JPEG_MAGIC);
    expect(jpegWidth(jpeg)).toBeLessThanOrEqual(640);
  });

  it('should generate a JPEG for a 1s video', async () => {
    const jpeg = await service.generate(fixtures.shortVideo, 1);

    expect([...jpeg.subarray(0, 3)]).toEqual(JPEG_MAGIC);
  });

  it('should throw THUMBNAIL_FAILED and leave no temp dir for a corrupted file', async () => {
    const before = (await readdir(tmpdir())).filter((n) =>
      n.startsWith('thumb-'),
    );

    await expect(
      service.generate(fixtures.corruptedVideo, 3),
    ).rejects.toMatchObject({ reason: 'THUMBNAIL_FAILED' });

    const after = (await readdir(tmpdir())).filter((n) =>
      n.startsWith('thumb-'),
    );
    expect(after).toEqual(before);
  });
});
