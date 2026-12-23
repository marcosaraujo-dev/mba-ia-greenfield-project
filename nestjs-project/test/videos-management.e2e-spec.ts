import request from 'supertest';
import { Category } from '../src/categories/entities/category.entity';
import {
  CATEGORY_SEED,
  seedCategories,
} from '../src/database/seeds/categories.seed';
import { Channel } from '../src/channels/entities/channel.entity';
import { User } from '../src/users/entities/user.entity';
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
  seedVideo,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

const OWNER = 'owner@example.com';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface Body {
  status?: string;
  publishedAt?: string | null;
  visibility?: string;
  categoryId?: string | null;
  nickname?: string;
  total?: number;
  items?: Array<{ publicId: string; status?: string }>;
  thumbnail?: { url: string } | null;
}

describe('videos-management (fluxo completo)', () => {
  let ctx: E2eContext;
  let token: string;

  const http = () => request(ctx.app.getHttpServer());
  const auth = (r: request.Test, t: string | null = token) =>
    t ? r.set('Authorization', `Bearer ${t}`) : r;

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

  test('editar → thumbnail → publicar → painel → página pública → despublicar', async () => {
    await seedCategories(ctx.dataSource);
    const music = await ctx.dataSource
      .getRepository(Category)
      .findOneByOrFail({ slug: 'music' });
    expect(await ctx.dataSource.getRepository(Category).count()).toBe(
      CATEGORY_SEED.length,
    );
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      withObjects: true,
    });
    const id = video.public_id;

    // categorias públicas
    const categories = (await http().get('/categories').expect(200))
      .body as unknown[];
    expect(categories).toHaveLength(10);

    // edição
    const edited = await auth(http().patch(`/videos/${id}`))
      .send({ title: 'Aula 1', categoryId: music.id, visibility: 'public' })
      .expect(200);
    expect((edited.body as Body).categoryId).toBe(music.id);

    // thumbnail customizada
    const thumb = await auth(http().put(`/videos/${id}/thumbnail`))
      .attach('file', PNG, 'capa.png')
      .expect(200);
    expect((thumb.body as Body).thumbnail?.url).toContain(
      'thumbnail-custom.png',
    );

    // antes de publicar: fora da lista pública, no painel como draft
    const owner = await ctx.dataSource
      .getRepository(User)
      .findOneByOrFail({ email: OWNER });
    const channel = await ctx.dataSource
      .getRepository(Channel)
      .findOneByOrFail({ user_id: owner.id });
    expect(
      (
        (await http().get(`/channels/${channel.nickname}/videos`).expect(200))
          .body as Body
      ).total,
    ).toBe(0);
    const draftPanel = (await auth(http().get('/videos')).expect(200))
      .body as Body;
    expect(draftPanel.items?.[0].status).toBe('draft');

    // publicação
    const published = (
      await auth(http().post(`/videos/${id}/publish`)).expect(200)
    ).body as Body;
    expect(published.publishedAt).not.toBeNull();
    const panel = (await auth(http().get('/videos')).expect(200)).body as Body;
    expect(panel.items?.[0]).toMatchObject({
      publicId: id,
      status: 'published',
    });

    // edição do canal e página pública
    const renamed = await auth(http().patch('/channels/me'))
      .send({ nickname: 'Meu_Canal', description: 'Canal de teste' })
      .expect(200);
    expect((renamed.body as Body).nickname).toBe('meu_canal');
    await http().get('/channels/meu_canal').expect(200);
    await http().get(`/channels/${channel.nickname}`).expect(404);
    const publicList = (
      await http().get('/channels/meu_canal/videos').expect(200)
    ).body as Body;
    expect(publicList.total).toBe(1);
    expect(publicList.items?.[0].publicId).toBe(id);

    // isolamento: outro usuário não alcança as rotas do vídeo
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();
    await auth(http().patch(`/videos/${id}`), other)
      .send({ title: 'x' })
      .expect(404);
    await auth(http().post(`/videos/${id}/unpublish`), other).expect(404);
    await auth(http().put(`/videos/${id}/thumbnail`), other)
      .attach('file', PNG, 'capa.png')
      .expect(404);
    expect(
      ((await auth(http().get('/videos'), other).expect(200)).body as Body)
        .total,
    ).toBe(0);

    // despublicação
    const draft = (
      await auth(http().post(`/videos/${id}/unpublish`)).expect(200)
    ).body as Body;
    expect(draft.publishedAt).toBeNull();
    expect(
      (
        (await http().get('/channels/meu_canal/videos').expect(200))
          .body as Body
      ).total,
    ).toBe(0);
    const backToDraft = (await auth(http().get('/videos')).expect(200))
      .body as Body;
    expect(backToDraft.items?.[0].status).toBe('draft');
  });

  test('vídeo unlisted publicado aparece no painel e nunca na lista pública', async () => {
    const music = await ctx.dataSource
      .getRepository(Category)
      .save({ slug: 'music', name: 'Música' });
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      category_id: music.id,
    });
    await auth(http().patch(`/videos/${video.public_id}`))
      .send({ visibility: 'unlisted' })
      .expect(200);
    await auth(http().post(`/videos/${video.public_id}/publish`)).expect(200);
    const owner = await ctx.dataSource
      .getRepository(User)
      .findOneByOrFail({ email: OWNER });
    const channel = await ctx.dataSource
      .getRepository(Channel)
      .findOneByOrFail({ user_id: owner.id });

    const panel = (await auth(http().get('/videos')).expect(200)).body as Body;
    const publicList = (
      await http().get(`/channels/${channel.nickname}/videos`).expect(200)
    ).body as Body;

    expect(panel.items?.[0]).toMatchObject({ status: 'published' });
    expect(publicList.total).toBe(0);
  });
});
