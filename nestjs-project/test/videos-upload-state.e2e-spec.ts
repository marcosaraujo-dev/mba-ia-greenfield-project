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

interface StateBody {
  status: string;
  uploadedParts: Array<{ partNumber: number; size: number }>;
  error?: string;
  urls?: Array<{ url: string }>;
}

describe('videos-upload-state', () => {
  let ctx: E2eContext;
  let token: string;

  const get = (publicId: string, auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).get(
      `/videos/${publicId}/upload`,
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
    token = await registerConfirmAndLogin(ctx.app, 'owner@example.com');
    ctx.throttlerStorage.storage.clear();
  });

  test('estado-sem-partes', async () => {
    const publicId = await initiateUpload(ctx.app, token);

    const res = await get(publicId).expect(200);

    expect((res.body as StateBody).uploadedParts).toEqual([]);
    expect((res.body as StateBody).status).toBe('draft');
  });

  test('estado-com-parte-enviada', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    const urls = await request(ctx.app.getHttpServer())
      .post(`/videos/${publicId}/upload/part-urls`)
      .set('Authorization', `Bearer ${token}`)
      .send({ partNumbers: [1] })
      .expect(200);
    const data = Buffer.alloc(5 * 1024 * 1024, 1);
    const put = await presignedRequest(
      (urls.body as StateBody).urls![0].url,
      'PUT',
      { 'Content-Length': String(data.length) },
      data,
    );
    expect(put.status).toBe(200);

    const res = await get(publicId).expect(200);

    expect((res.body as StateBody).uploadedParts).toEqual([
      { partNumber: 1, size: data.length },
    ]);
  });

  test('nao-dono-ou-inexistente', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const foreign = await get(publicId, other).expect(404);
    const missing = await get('does-not-exist').expect(404);

    expect((foreign.body as StateBody).error).toBe('VIDEO_NOT_FOUND');
    expect((missing.body as StateBody).error).toBe('VIDEO_NOT_FOUND');
  });

  test('fora-de-draft', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    await ctx.dataSource
      .getRepository(Video)
      .update({ public_id: publicId }, { status: VideoStatus.PROCESSING });

    const res = await get(publicId).expect(409);

    expect((res.body as StateBody).error).toBe('VIDEO_UPLOAD_NOT_ACTIVE');
  });

  test('sem-token', async () => {
    await get('any', null).expect(401);
  });
});
