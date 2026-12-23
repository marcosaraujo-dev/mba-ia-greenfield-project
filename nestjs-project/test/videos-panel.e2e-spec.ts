import request from 'supertest';
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
  seedVideo,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface PanelItem {
  publicId: string;
  title: string;
  status: string;
  visibility: string;
  thumbnail: unknown;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string | null;
  createdAt: string;
}
interface PanelBody {
  items: PanelItem[];
  total: number;
  page: number;
  pageSize: number;
  error?: string;
}

const OWNER = 'owner@example.com';

describe('videos-panel', () => {
  let ctx: E2eContext;
  let token: string;

  const list = (query = '', auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).get(`/videos${query}`);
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

  test('padroes', async () => {
    for (const title of ['primeiro', 'segundo', 'terceiro']) {
      await seedVideo(ctx, {
        ownerEmail: OWNER,
        status: VideoStatus.READY,
        title,
      });
    }

    const res = await list().expect(200);
    const body = res.body as PanelBody;

    expect(body).toMatchObject({ total: 3, page: 1, pageSize: 20 });
    expect(body.items.map((i) => i.title)).toEqual([
      'terceiro',
      'segundo',
      'primeiro',
    ]);
  });

  test('filtro-ordenacao-paginacao', async () => {
    const base = new Date('2026-01-01T00:00:00Z').getTime();
    for (let i = 0; i < 7; i++) {
      await seedVideo(ctx, {
        ownerEmail: OWNER,
        status: VideoStatus.READY,
        title: `pub${i}`,
        published_at: new Date(base + i * 86_400_000),
      });
    }
    await seedVideo(ctx, { ownerEmail: OWNER, status: VideoStatus.READY });

    const res = await list(
      '?status=published&pageSize=5&sortBy=published_at&order=asc',
    ).expect(200);
    const body = res.body as PanelBody;

    expect(body.total).toBe(7);
    expect(body.pageSize).toBe(5);
    expect(body.items.map((i) => i.title)).toEqual([
      'pub0',
      'pub1',
      'pub2',
      'pub3',
      'pub4',
    ]);
    expect(body.items.every((i) => i.status === 'published')).toBe(true);
  });

  test.each(['pageSize=51', 'page=0', 'status=ready', 'sortBy=title'])(
    'parametros-invalidos: %s',
    async (query) => {
      const res = await list(`?${query}`).expect(400);

      expect((res.body as PanelBody).error).toBe('VALIDATION_ERROR');
    },
  );

  test('campos-do-item', async () => {
    await seedVideo(ctx, { ownerEmail: OWNER, status: VideoStatus.DRAFT });
    await seedVideo(ctx, { ownerEmail: OWNER, status: VideoStatus.PROCESSING });
    await seedVideo(ctx, { ownerEmail: OWNER, status: VideoStatus.ERROR });
    await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      withObjects: true,
      view_count: 9,
      like_count: 4,
      comment_count: 2,
      published_at: new Date(),
    });

    const body = (await list().expect(200)).body as PanelBody;

    expect(body.items.map((i) => i.status).sort()).toEqual([
      'draft',
      'error',
      'processing',
      'published',
    ]);
    for (const item of body.items) {
      expect(Object.keys(item).sort()).toEqual(
        [
          'commentCount',
          'createdAt',
          'likeCount',
          'publicId',
          'publishedAt',
          'status',
          'thumbnail',
          'title',
          'viewCount',
          'visibility',
        ].sort(),
      );
    }
    const published = body.items.find((i) => i.status === 'published')!;
    expect(published).toMatchObject({
      viewCount: 9,
      likeCount: 4,
      commentCount: 2,
    });
    expect(published.thumbnail).not.toBeNull();
  });

  test('isolamento-e-sem-token', async () => {
    await seedVideo(ctx, { ownerEmail: OWNER, status: VideoStatus.READY });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();
    await seedVideo(ctx, {
      ownerEmail: 'other@example.com',
      status: VideoStatus.READY,
      title: 'do-outro',
    });
    await seedVideo(ctx, {
      ownerEmail: 'other@example.com',
      status: VideoStatus.READY,
      title: 'do-outro-2',
    });

    const mine = (await list().expect(200)).body as PanelBody;
    const theirs = (await list('', other).expect(200)).body as PanelBody;

    expect(mine.total).toBe(1);
    expect(theirs.total).toBe(2);
    expect(theirs.items.every((i) => i.title.startsWith('do-outro'))).toBe(
      true,
    );
    await list('', null).expect(401);
  });

  test('detalhe-nao-capturado', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });

    const res = await request(ctx.app.getHttpServer())
      .get(`/videos/${video.public_id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body).toHaveProperty('publicId', video.public_id);
    expect(res.body).not.toHaveProperty('items');
    expect(res.body).toHaveProperty('originalFilename');
  });
});
