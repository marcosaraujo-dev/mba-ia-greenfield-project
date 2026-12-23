import request from 'supertest';
import { Category } from '../src/categories/entities/category.entity';
import {
  Video,
  VideoStatus,
  VideoVisibility,
} from '../src/videos/entities/video.entity';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
  seedVideo,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface DetailBody {
  publishedAt: string | null;
  categoryId: string | null;
  visibility: string;
  error?: string;
}

const OWNER = 'owner@example.com';

describe('videos-unpublish', () => {
  let ctx: E2eContext;
  let token: string;
  let category: Category;

  const call = (
    action: 'publish' | 'unpublish',
    publicId: string,
    auth: string | null = token,
  ) => {
    const req = request(ctx.app.getHttpServer()).post(
      `/videos/${publicId}/${action}`,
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
    category = await ctx.dataSource
      .getRepository(Category)
      .save({ slug: 'music', name: 'Música' });
  });

  test('despublicar-feliz', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
      visibility: VideoVisibility.UNLISTED,
      published_at: new Date(),
    });

    const res = await call('unpublish', video.public_id).expect(200);
    const body = res.body as DetailBody;

    expect(body.publishedAt).toBeNull();
    expect(body.categoryId).toBe(category.id);
    expect(body.visibility).toBe('unlisted');
    const row = await ctx.dataSource
      .getRepository(Video)
      .findOneByOrFail({ id: video.id });
    expect(row.published_at).toBeNull();
  });

  test('republicar', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
      published_at: new Date('2026-01-01T00:00:00Z'),
    });

    await call('unpublish', video.public_id).expect(200);
    const res = await call('publish', video.public_id).expect(200);

    const publishedAt = (res.body as DetailBody).publishedAt as string;
    expect(new Date(publishedAt).getTime()).toBeGreaterThan(
      new Date('2026-01-01T00:00:00Z').getTime(),
    );
  });

  test('nao-publicado', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
    });

    const res = await call('unpublish', video.public_id).expect(409);

    expect((res.body as DetailBody).error).toBe('VIDEO_NOT_PUBLISHED');
  });

  test('nao-dono-e-sem-token', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
      published_at: new Date(),
    });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const foreign = await call('unpublish', video.public_id, other).expect(404);
    const missing = await call('unpublish', 'does-not-exist').expect(404);

    expect((foreign.body as DetailBody).error).toBe('VIDEO_NOT_FOUND');
    expect(missing.body).toEqual(foreign.body);
    await call('unpublish', video.public_id, null).expect(401);
  });
});
