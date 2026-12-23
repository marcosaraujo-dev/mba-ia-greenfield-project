import request from 'supertest';
import { Video, VideoStatus } from '../src/videos/entities/video.entity';
import { StorageService } from '../src/storage/storage.service';
import {
  createE2eApp,
  initiateUpload,
  registerConfirmAndLogin,
  resetE2eState,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface ErrorBody {
  error?: string;
}

describe('videos-abort-upload', () => {
  let ctx: E2eContext;
  let token: string;

  const del = (publicId: string, auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).delete(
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

  test('abortar-feliz', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    const video = await ctx.dataSource
      .getRepository(Video)
      .findOneByOrFail({ public_id: publicId });

    const res = await del(publicId).expect(204);

    expect(res.text).toBe('');
    const state = await request(ctx.app.getHttpServer())
      .get(`/videos/${publicId}/upload`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect((state.body as ErrorBody).error).toBe('VIDEO_NOT_FOUND');
    await expect(
      ctx.app
        .get(StorageService)
        .listParts(video.storage_key, video.upload_id as string),
    ).rejects.toThrow();
  });

  test('fora-de-draft', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    await ctx.dataSource
      .getRepository(Video)
      .update({ public_id: publicId }, { status: VideoStatus.PROCESSING });

    const res = await del(publicId).expect(409);

    expect((res.body as ErrorBody).error).toBe('VIDEO_UPLOAD_NOT_ACTIVE');
    expect(await ctx.dataSource.getRepository(Video).count()).toBe(1);
  });

  test('nao-dono-e-sem-token', async () => {
    const publicId = await initiateUpload(ctx.app, token);
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    await del(publicId, other).expect(404);
    expect(await ctx.dataSource.getRepository(Video).count()).toBe(1);
    await del(publicId, null).expect(401);
  });
});
