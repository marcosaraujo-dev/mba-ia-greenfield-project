import request from 'supertest';
import { Category } from '../src/categories/entities/category.entity';
import { Channel } from '../src/channels/entities/channel.entity';
import { User } from '../src/users/entities/user.entity';
import {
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

interface ListBody {
  items: Array<Record<string, unknown> & { publicId: string; title: string }>;
  total: number;
  page: number;
  pageSize: number;
  error?: string;
}

const OWNER = 'owner@example.com';
const day = (n: number) => new Date(Date.UTC(2026, 0, n));

describe('channels-videos', () => {
  let ctx: E2eContext;
  let token: string;
  let nickname: string;

  const list = (query = '', nick = nickname) =>
    request(ctx.app.getHttpServer()).get(`/channels/${nick}/videos${query}`);
  const nicknameOf = async (email: string) => {
    const user = await ctx.dataSource
      .getRepository(User)
      .findOneByOrFail({ email });
    return (
      await ctx.dataSource
        .getRepository(Channel)
        .findOneByOrFail({ user_id: user.id })
    ).nickname;
  };
  const authed = (path: string, method: 'post') =>
    request(ctx.app.getHttpServer())
      [method](path)
      .set('Authorization', `Bearer ${token}`);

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
    nickname = await nicknameOf(OWNER);
  });

  const published = (title: string, n: number, over = {}) =>
    seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      title,
      published_at: day(n),
      ...over,
    });

  test('somente-publicos', async () => {
    await published('antigo', 1);
    await published('recente', 3);
    await published('meio', 2);
    await seedVideo(ctx, { ownerEmail: OWNER, status: VideoStatus.DRAFT });

    const res = await list().expect(200);
    const body = res.body as ListBody;

    expect(body.total).toBe(3);
    expect(body.items.map((i) => i.title)).toEqual([
      'recente',
      'meio',
      'antigo',
    ]);
  });

  test('exclusoes', async () => {
    const category = await ctx.dataSource
      .getRepository(Category)
      .save({ slug: 'music', name: 'Música' });
    await published('visivel', 1);
    await published('unlisted', 2, { visibility: VideoVisibility.UNLISTED });
    await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      title: 'rascunho',
    });
    const toggled = await published('despublicado', 3, {
      category_id: category.id,
    });
    await authed(`/videos/${toggled.public_id}/unpublish`, 'post').expect(200);

    const hidden = (await list().expect(200)).body as ListBody;
    expect(hidden.items.map((i) => i.title)).toEqual(['visivel']);

    await authed(`/videos/${toggled.public_id}/publish`, 'post').expect(200);
    const back = (await list().expect(200)).body as ListBody;
    expect(back.items.map((i) => i.title)).toContain('despublicado');
  });

  test('campos-do-item', async () => {
    await published('com-campos', 1, { withObjects: true, view_count: 7 });

    const item = ((await list().expect(200)).body as ListBody).items[0];

    expect(Object.keys(item).sort()).toEqual(
      [
        'durationSeconds',
        'publicId',
        'publishedAt',
        'thumbnail',
        'title',
        'viewCount',
      ].sort(),
    );
    expect(item).toMatchObject({ viewCount: 7, durationSeconds: 3.2 });
    expect(item.thumbnail).not.toBeNull();
    expect(item).not.toHaveProperty('status');
    expect(item).not.toHaveProperty('visibility');
    expect(item).not.toHaveProperty('errorReason');
  });

  test('paginacao', async () => {
    for (let i = 1; i <= 5; i++) await published(`v${i}`, i);
    await published('oculto', 9, { visibility: VideoVisibility.UNLISTED });

    const body = (await list('?page=2&pageSize=2').expect(200))
      .body as ListBody;

    expect(body).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(body.items.map((i) => i.title)).toEqual(['v3', 'v2']);
  });

  test('validacao-e-nao-encontrado', async () => {
    const invalid = await list('?pageSize=51').expect(400);
    await list('?page=1e20').expect(400);
    const missing = await list('', 'inexistente').expect(404);

    expect((invalid.body as ListBody).error).toBe('VALIDATION_ERROR');
    expect((missing.body as ListBody).error).toBe('CHANNEL_NOT_FOUND');
  });

  test('isolamento-por-canal', async () => {
    await published('do-a', 1);
    await registerConfirmAndLogin(ctx.app, 'other@example.com');
    await seedVideo(ctx, {
      ownerEmail: 'other@example.com',
      status: VideoStatus.READY,
      title: 'do-b',
      published_at: day(2),
    });

    const body = (await list().expect(200)).body as ListBody;

    expect(body.items.map((i) => i.title)).toEqual(['do-a']);
  });
});
