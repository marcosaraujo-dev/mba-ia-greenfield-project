import request from 'supertest';
import { Channel } from '../src/channels/entities/channel.entity';
import { Video } from '../src/videos/entities/video.entity';
import { StorageService } from '../src/storage/storage.service';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface InitiateBody {
  publicId: string;
  status: string;
  partSize: number;
  totalParts: number;
  error?: string;
}

describe('videos-initiate-upload', () => {
  let ctx: E2eContext;
  let token: string;

  const post = (body: object, auth = true) => {
    const req = request(ctx.app.getHttpServer()).post('/videos');
    return auth
      ? req.set('Authorization', `Bearer ${token}`).send(body)
      : req.send(body);
  };
  const valid = {
    filename: 'aula.mp4',
    contentType: 'video/mp4',
    sizeBytes: 150_000_000,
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

  test('iniciar-upload-feliz', async () => {
    const res = await post(valid).expect(201);
    const body = res.body as InitiateBody;

    expect(body.publicId).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(body).toMatchObject({
      status: 'draft',
      partSize: 67_108_864,
      totalParts: 3,
    });
    const video = await ctx.dataSource
      .getRepository(Video)
      .findOneByOrFail({ public_id: body.publicId });
    const channel = await ctx.dataSource
      .getRepository(Channel)
      .findOneByOrFail({});
    expect(video.title).toBe('aula');
    expect(video.storage_key).toBe(`videos/${video.id}/original`);
    expect(video.upload_id).toBeTruthy();
    expect(video.channel_id).toBe(channel.id);
  });

  test('limite-de-tamanho', async () => {
    const tooLarge = await post({ ...valid, sizeBytes: 10_737_418_241 }).expect(
      413,
    );
    expect((tooLarge.body as InitiateBody).error).toBe('VIDEO_FILE_TOO_LARGE');

    const max = await post({ ...valid, sizeBytes: 10_737_418_240 }).expect(201);
    expect((max.body as InitiateBody).totalParts).toBe(160);
  });

  test('validacao-do-corpo', async () => {
    for (const body of [
      { ...valid, contentType: 'image/png' },
      { ...valid, sizeBytes: 0 },
      { ...valid, extra: true },
    ]) {
      const res = await post(body).expect(400);
      expect((res.body as InitiateBody).error).toBe('VALIDATION_ERROR');
    }
  });

  test('autenticacao-e-canal', async () => {
    await post(valid, false).expect(401);

    await ctx.dataSource
      .getRepository(Channel)
      .createQueryBuilder()
      .delete()
      .execute();
    const res = await post(valid).expect(404);
    expect((res.body as InitiateBody).error).toBe('CHANNEL_NOT_FOUND');
  });

  test('falha-do-multipart-sem-orfao', async () => {
    const storage = ctx.app.get(StorageService);
    jest
      .spyOn(storage, 'createMultipartUpload')
      .mockRejectedValueOnce(new Error('s3 down'));

    const res = await post(valid);

    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(await ctx.dataSource.getRepository(Video).count()).toBe(0);
  });

  test('rate-limit', async () => {
    const invalid = { filename: '' };
    for (let i = 0; i < 60; i++) {
      await post(invalid);
    }
    await post(invalid).expect(429);
  });
});
