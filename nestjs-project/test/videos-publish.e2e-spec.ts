import request from 'supertest';
import { Category } from '../src/categories/entities/category.entity';
import { Video, VideoStatus } from '../src/videos/entities/video.entity';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
  seedVideo,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface DetailBody {
  publishedAt: string | null;
  visibility: string;
  error?: string;
}

const OWNER = 'owner@example.com';

describe('videos-publish', () => {
  let ctx: E2eContext;
  let token: string;
  let category: Category;

  const publish = (publicId: string, auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).post(
      `/videos/${publicId}/publish`,
    );
    return auth ? req.set('Authorization', `Bearer ${auth}`) : req;
  };
  const stored = (id: string) =>
    ctx.dataSource.getRepository(Video).findOneByOrFail({ id });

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
    category = await ctx.dataSource
      .getRepository(Category)
      .save({ slug: 'music', name: 'Música' });
  });

  test('publicar-feliz', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
    });

    const res = await publish(video.public_id).expect(200);
    const body = res.body as DetailBody;

    expect(new Date(body.publishedAt as string).toISOString()).toBe(
      body.publishedAt,
    );
    expect(body.visibility).toBe('public');
    expect((await stored(video.id)).published_at).not.toBeNull();
  });

  test.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
    'nao-pronto: %s',
    async (status) => {
      const video = await seedVideo(ctx, {
        ownerEmail: OWNER,
        status,
        category_id: category.id,
      });

      const res = await publish(video.public_id).expect(409);

      expect((res.body as DetailBody).error).toBe('VIDEO_NOT_READY');
      expect((await stored(video.id)).published_at).toBeNull();
    },
  );

  test('sem-categoria', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });

    const res = await publish(video.public_id).expect(422);

    expect((res.body as DetailBody).error).toBe('VIDEO_CATEGORY_REQUIRED');
  });

  test('ja-publicado', async () => {
    const original = new Date('2026-02-02T10:00:00Z');
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
      published_at: original,
    });

    const res = await publish(video.public_id).expect(409);

    expect((res.body as DetailBody).error).toBe('VIDEO_ALREADY_PUBLISHED');
    expect((await stored(video.id)).published_at?.toISOString()).toBe(
      original.toISOString(),
    );
  });

  test('nao-dono-e-sem-token', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
    });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const foreign = await publish(video.public_id, other).expect(404);
    const missing = await publish('does-not-exist').expect(404);

    expect((foreign.body as DetailBody).error).toBe('VIDEO_NOT_FOUND');
    expect(missing.body).toEqual(foreign.body);
    await publish(video.public_id, null).expect(401);
    expect((await stored(video.id)).published_at).toBeNull();
  });
});
