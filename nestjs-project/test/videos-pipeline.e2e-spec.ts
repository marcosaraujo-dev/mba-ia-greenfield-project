import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { presignedRequest } from '../src/test/presigned-http';
import { WorkerModule } from '../src/worker.module';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
} from '../src/test/e2e-app';
import type { INestApplicationContext } from '@nestjs/common';
import type { E2eContext } from '../src/test/e2e-app';

const run = promisify(execFile);
const PART_SIZE = 5 * 1024 * 1024;
const POLL_INTERVAL_MS = 500;
const POLL_TIMEOUT_MS = 60_000;

interface VideoBody {
  status: string;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  thumbnail: { url: string } | null;
  errorReason: string | null;
}

describe('videos-pipeline', () => {
  let ctx: E2eContext;
  let worker: INestApplicationContext;
  let token: string;
  let dir: string;
  let mp4: Buffer;
  const originalPartSize = process.env.VIDEO_PART_SIZE_BYTES;

  const auth = (req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pipeline-'));
    const file = join(dir, 'big.mp4');
    // ~10-15 MiB: ruído de alto bitrate para render mais de uma parte de 5 MiB
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '10',
      '-c:v',
      'libx264',
      '-b:v',
      '12M',
      '-minrate',
      '12M',
      '-maxrate',
      '12M',
      '-bufsize',
      '24M',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      file,
    ]);
    mp4 = await readFile(file);
    process.env.VIDEO_PART_SIZE_BYTES = String(PART_SIZE);
    ctx = await createE2eApp();
    const workerModule = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();
    worker = await workerModule.createNestApplication().init();
  }, 120000);

  afterAll(async () => {
    await worker?.close();
    await resetE2eState(ctx);
    await ctx.app.close();
    await rm(dir, { recursive: true, force: true });
    if (originalPartSize === undefined)
      delete process.env.VIDEO_PART_SIZE_BYTES;
    else process.env.VIDEO_PART_SIZE_BYTES = originalPartSize;
  });

  beforeEach(async () => {
    await resetE2eState(ctx);
    token = await registerConfirmAndLogin(ctx.app, 'owner@example.com');
    ctx.throttlerStorage.storage.clear();
  });

  async function pollUntilSettled(publicId: string): Promise<VideoBody> {
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    for (;;) {
      const res = await auth(
        request(ctx.app.getHttpServer()).get(`/videos/${publicId}`),
      ).expect(200);
      const body = res.body as VideoBody;
      if (body.status === 'ready' || body.status === 'error') return body;
      if (Date.now() > deadline) throw new Error('timeout waiting for ready');
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  }

  test('upload em partes → ready → stream com Range → download', async () => {
    const start = await auth(request(ctx.app.getHttpServer()).post('/videos'))
      .send({
        filename: 'Aula final.mp4',
        contentType: 'video/mp4',
        sizeBytes: mp4.length,
      })
      .expect(201);
    const { publicId, totalParts, partSize } = start.body as {
      publicId: string;
      totalParts: number;
      partSize: number;
    };
    expect(partSize).toBe(PART_SIZE);
    expect(totalParts).toBeGreaterThan(1);

    const partNumbers = Array.from({ length: totalParts }, (_, i) => i + 1);
    const signed = await auth(
      request(ctx.app.getHttpServer()).post(
        `/videos/${publicId}/upload/part-urls`,
      ),
    )
      .send({ partNumbers })
      .expect(200);
    for (const { partNumber, url } of (
      signed.body as { urls: Array<{ partNumber: number; url: string }> }
    ).urls) {
      const data = mp4.subarray(
        (partNumber - 1) * PART_SIZE,
        partNumber * PART_SIZE,
      );
      const put = await presignedRequest(
        url,
        'PUT',
        { 'Content-Length': String(data.length) },
        data,
      );
      expect(put.status).toBe(200);
    }

    await auth(
      request(ctx.app.getHttpServer()).post(
        `/videos/${publicId}/upload/complete`,
      ),
    ).expect(202);

    const video = await pollUntilSettled(publicId);
    expect(video.status).toBe('ready');
    expect(video.width).toBe(1280);
    expect(video.height).toBe(720);
    expect(video.durationSeconds).toBeGreaterThan(9);
    const thumb = await presignedRequest(video.thumbnail!.url, 'GET');
    expect(thumb.status).toBe(200);
    expect(thumb.headers['content-type']).toBe('image/jpeg');

    const stream = await auth(
      request(ctx.app.getHttpServer()).get(`/videos/${publicId}/stream`),
    ).expect(200);
    const range = await presignedRequest(
      (stream.body as { url: string }).url,
      'GET',
      { Range: 'bytes=0-1023' },
    );
    expect(range.status).toBe(206);
    expect(range.body.length).toBe(1024);

    const download = await auth(
      request(ctx.app.getHttpServer()).get(`/videos/${publicId}/download`),
    ).expect(200);
    const file = await presignedRequest(
      (download.body as { url: string }).url,
      'GET',
    );
    expect(file.headers['content-disposition']).toContain('attachment');
    expect(file.headers['content-disposition']).toContain('Aula final.mp4');
    expect(file.body.length).toBe(mp4.length);
  }, 180000);
});
