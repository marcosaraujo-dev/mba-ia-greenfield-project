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

describe('videos-download', () => {
  let ctx: E2eContext;
  let token: string;

  const get = (publicId: string, auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).get(
      `/videos/${publicId}/download`,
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

  test('download-ready', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      withObjects: true,
      filename: 'aula.mp4',
    });

    const res = await get(video.public_id).expect(200);
    const file = await presignedRequest((res.body as UrlBody).url, 'GET');

    expect((res.body as UrlBody).expiresAt).toBeDefined();
    expect(file.headers['content-disposition']).toContain('attachment');
    expect(file.headers['content-disposition']).toContain('aula.mp4');
    expect(file.body.length).toBe(video.size_bytes);
  });

  test('nome-com-acento-e-aspas', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      withObjects: true,
      filename: 'Introdução "final".mp4',
    });

    const res = await get(video.public_id).expect(200);
    const file = await presignedRequest((res.body as UrlBody).url, 'GET');

    expect(file.status).toBe(200);
    const header = file.headers['content-disposition'] as string;
    expect(header).toContain('filename="Introducao final.mp4"');
    expect(header).toContain(
      "filename*=UTF-8''Introdu%C3%A7%C3%A3o%20final.mp4",
    );
    expect(file.body.length).toBe(video.size_bytes);
  });

  test('nao-pronto-nao-dono-e-sem-token', async () => {
    const draft = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.DRAFT,
    });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const notReady = await get(draft.public_id).expect(409);
    expect((notReady.body as UrlBody).error).toBe('VIDEO_NOT_READY');
    await get(draft.public_id, other).expect(404);
    await get(draft.public_id, null).expect(401);
  });
});
