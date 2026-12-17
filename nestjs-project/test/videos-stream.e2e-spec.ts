import request from 'supertest';
import { VideoStatus } from '../src/videos/entities/video.entity';
import { presignedRequest } from '../src/test/presigned-http';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
  seedVideo,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface UrlBody {
  url: string;
  expiresAt: string;
  error?: string;
}

const OWNER = 'owner@example.com';

describe('videos-stream', () => {
  let ctx: E2eContext;
  let token: string;

  const get = (publicId: string, auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).get(
      `/videos/${publicId}/stream`,
    );
    return auth ? req.set('Authorization', `Bearer ${auth}`) : req;
  };

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  afterAll(async () => {
    await resetE2eState(ctx);
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetE2eState(ctx);
    token = await registerConfirmAndLogin(ctx.app, OWNER);
    ctx.throttlerStorage.storage.clear();
  });

  test('stream-ready', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      withObjects: true,
    });

    const res = await get(video.public_id).expect(200);
    const body = res.body as UrlBody;

    expect(body.url).toBeDefined();
    expect(body.expiresAt).toBeDefined();
    const part = await presignedRequest(body.url, 'GET', {
      Range: 'bytes=0-1023',
    });
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe('bytes 0-1023/4096');
    expect(part.body.length).toBe(1024);
  });

  test('nao-pronto', async () => {
    for (const status of [
      VideoStatus.DRAFT,
      VideoStatus.PROCESSING,
      VideoStatus.ERROR,
    ]) {
      const video = await seedVideo(ctx, { ownerEmail: OWNER, status });

      const res = await get(video.public_id).expect(409);

      expect((res.body as UrlBody).error).toBe('VIDEO_NOT_READY');
    }
  });

  test('nao-dono-e-sem-token', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const res = await get(video.public_id, other).expect(404);

    expect((res.body as UrlBody).error).toBe('VIDEO_NOT_FOUND');
    await get(video.public_id, null).expect(401);
  });
});
