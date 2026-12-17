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

interface VideoBody {
  status: string;
  sizeBytes: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  bitRate: number | null;
  errorReason: string | null;
  thumbnail: { url: string; expiresAt: string } | null;
  error?: string;
  message?: string;
}

const OWNER = 'owner@example.com';

describe('videos-get', () => {
  let ctx: E2eContext;
  let token: string;

  const get = (publicId: string, auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).get(`/videos/${publicId}`);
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

  test('video-draft', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.DRAFT,
    });

    const res = await get(video.public_id).expect(200);
    const body = res.body as VideoBody;

    expect(body.status).toBe('draft');
    expect(body.durationSeconds).toBeNull();
    expect(body.thumbnail).toBeNull();
    expect(typeof body.sizeBytes).toBe('number');
  });

  test('video-ready', async () => {
    const before = Date.now();
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      withObjects: true,
    });

    const res = await get(video.public_id).expect(200);
    const body = res.body as VideoBody;

    expect(body).toMatchObject({
      durationSeconds: 3.2,
      width: 320,
      height: 240,
      videoCodec: 'h264',
      audioCodec: 'aac',
      bitRate: 120000,
    });
    const delta = new Date(body.thumbnail!.expiresAt).getTime() - before;
    expect(delta).toBeGreaterThan(3_590_000);
    expect(delta).toBeLessThan(3_610_000);
    const thumb = await presignedRequest(body.thumbnail!.url, 'GET');
    expect(thumb.status).toBe(200);
    expect(thumb.headers['content-type']).toBe('image/jpeg');
  });

  test('video-com-erro', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.ERROR,
    });

    const res = await get(video.public_id).expect(200);

    expect((res.body as VideoBody).errorReason).toBe('NO_VIDEO_STREAM');
  });

  test('nao-dono-inexistente-e-sem-token', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.DRAFT,
    });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const foreign = await get(video.public_id, other).expect(404);
    const missing = await get('does-not-exist').expect(404);

    expect((foreign.body as VideoBody).error).toBe('VIDEO_NOT_FOUND');
    expect(foreign.body).toEqual(missing.body);
    await get(video.public_id, null).expect(401);
  });
});
