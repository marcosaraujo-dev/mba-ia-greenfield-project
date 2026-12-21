import request from 'supertest';
import { Video, VideoStatus } from '../src/videos/entities/video.entity';
import { presignedRequest } from '../src/test/presigned-http';
import {
  createE2eApp,
  initiateUpload,
  registerConfirmAndLogin,
  resetE2eState,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface PartUrlsBody {
  urls: Array<{ partNumber: number; url: string }>;
  expiresAt: string;
  error?: string;
  uploadedParts?: Array<{ partNumber: number }>;
}

describe('videos-part-urls', () => {
  let ctx: E2eContext;
  let token: string;

  const post = (
    publicId: string,
    body: object,
    auth: string | null = token,
  ) => {
    const req = request(ctx.app.getHttpServer()).post(
      `/videos/${publicId}/upload/part-urls`,
    );
    return (auth ? req.set('Authorization', `Bearer ${auth}`) : req).send(body);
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
    token = await registerConfirmAndLogin(ctx.app, 'owner@example.com');
    ctx.throttlerStorage.storage.clear();
  });

  test('urls-feliz', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    const before = Date.now();

    const res = await post(publicId, { partNumbers: [1, 2] }).expect(200);
    const body = res.body as PartUrlsBody;

    expect(body.urls).toHaveLength(2);
    const delta = new Date(body.expiresAt).getTime() - before;
    expect(delta).toBeGreaterThan(3_590_000);
    expect(delta).toBeLessThan(3_610_000);
    const data = Buffer.alloc(5 * 1024 * 1024, 2);
    const put = await presignedRequest(
      body.urls[0].url,
      'PUT',
      { 'Content-Length': String(data.length) },
      data,
    );
    expect(put.status).toBe(200);
    const state = await request(ctx.app.getHttpServer())
      .get(`/videos/${publicId}/upload`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((state.body as PartUrlsBody).uploadedParts).toEqual([
      { partNumber: 1, size: data.length },
    ]);
  });

  test('numero-de-parte-invalido', async () => {
    const publicId = await initiateUpload(ctx.app, token);

    const res = await post(publicId, { partNumbers: [1, 4] }).expect(400);

    expect((res.body as PartUrlsBody).error).toBe('VIDEO_INVALID_PART_NUMBER');
  });

  test('validacao-do-corpo', async () => {
    const publicId = await initiateUpload(ctx.app, token);

    for (const partNumbers of [[], [0], [1, 1]]) {
      const res = await post(publicId, { partNumbers }).expect(400);
      expect((res.body as PartUrlsBody).error).toBe('VALIDATION_ERROR');
    }
  });

  test('estado-e-autorizacao', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const foreign = await post(publicId, { partNumbers: [1] }, other).expect(
      404,
    );
    expect((foreign.body as PartUrlsBody).error).toBe('VIDEO_NOT_FOUND');
    await post(publicId, { partNumbers: [1] }, null).expect(401);
    await ctx.dataSource
      .getRepository(Video)
      .update({ public_id: publicId }, { status: VideoStatus.PROCESSING });
    const res = await post(publicId, { partNumbers: [1] }).expect(409);
    expect((res.body as PartUrlsBody).error).toBe('VIDEO_UPLOAD_NOT_ACTIVE');
  });
});
