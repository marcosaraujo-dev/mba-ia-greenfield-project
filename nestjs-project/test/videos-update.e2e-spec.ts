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
  title: string;
  description: string | null;
  categoryId: string | null;
  visibility: string;
  error?: string;
}

const OWNER = 'owner@example.com';

describe('videos-update', () => {
  let ctx: E2eContext;
  let token: string;
  let category: Category;

  const patch = (
    publicId: string,
    body: Record<string, unknown>,
    auth: string | null = token,
  ) => {
    const req = request(ctx.app.getHttpServer())
      .patch(`/videos/${publicId}`)
      .send(body);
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

  test('atualizacao-completa', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });

    const res = await patch(video.public_id, {
      title: 'Aula 1',
      description: 'Introdução',
      categoryId: category.id,
      visibility: 'unlisted',
    }).expect(200);

    expect(res.body).toMatchObject({
      title: 'Aula 1',
      description: 'Introdução',
      categoryId: category.id,
      visibility: 'unlisted',
    });
    expect(await stored(video.id)).toMatchObject({
      title: 'Aula 1',
      description: 'Introdução',
      category_id: category.id,
      visibility: 'unlisted',
    });
  });

  test('atualizacao-parcial', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      description: 'antiga',
      category_id: category.id,
      visibility: VideoVisibility.UNLISTED,
    });

    const res = await patch(video.public_id, { title: 'Novo' }).expect(200);

    expect(res.body).toMatchObject({
      title: 'Novo',
      description: 'antiga',
      categoryId: category.id,
      visibility: 'unlisted',
    });
  });

  test('limpar-e-corpo-vazio', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      description: 'antiga',
    });

    const cleared = await patch(video.public_id, { description: null }).expect(
      200,
    );
    expect((cleared.body as DetailBody).description).toBeNull();

    const empty = await patch(video.public_id, {}).expect(200);
    expect(empty.body).toMatchObject({ title: 'aula', description: null });
  });

  test('categoria-inexistente', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });

    const res = await patch(video.public_id, {
      categoryId: '00000000-0000-4000-8000-000000000000',
    }).expect(400);

    expect((res.body as DetailBody).error).toBe('CATEGORY_NOT_FOUND');
  });

  test('categoria-nula', async () => {
    const published = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
      published_at: new Date(),
    });
    const draft = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: category.id,
    });

    const blocked = await patch(published.public_id, {
      categoryId: null,
    }).expect(422);
    expect((blocked.body as DetailBody).error).toBe('VIDEO_CATEGORY_REQUIRED');

    const ok = await patch(draft.public_id, { categoryId: null }).expect(200);
    expect((ok.body as DetailBody).categoryId).toBeNull();
  });

  test.each([
    ['title vazio', { title: '' }],
    ['title com 256 caracteres', { title: 'a'.repeat(256) }],
    ['visibility inválida', { visibility: 'private' }],
    ['propriedade status', { status: 'ready' }],
    ['propriedade publishedAt', { publishedAt: '2026-01-01T00:00:00Z' }],
  ])('validacao: %s', async (_name, body) => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });

    const res = await patch(video.public_id, body).expect(400);

    expect((res.body as DetailBody).error).toBe('VALIDATION_ERROR');
  });

  test('nao-dono-e-sem-token', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const foreign = await patch(video.public_id, { title: 'x' }, other).expect(
      404,
    );
    const missing = await patch('does-not-exist', { title: 'x' }).expect(404);

    expect((foreign.body as DetailBody).error).toBe('VIDEO_NOT_FOUND');
    expect(missing.body).toEqual(foreign.body);
    await patch(video.public_id, { title: 'x' }, null).expect(401);
  });
});
