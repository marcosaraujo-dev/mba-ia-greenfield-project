import request from 'supertest';
import { Category } from '../src/categories/entities/category.entity';
import { createE2eApp, resetE2eState } from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface CategoryBody {
  id: string;
  slug: string;
  name: string;
}

describe('categories-list', () => {
  let ctx: E2eContext;

  const list = () => request(ctx.app.getHttpServer()).get('/categories');

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  afterAll(async () => {
    await resetE2eState(ctx);
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetE2eState(ctx);
    ctx.throttlerStorage.storage.clear();
  });

  test('lista-ordenada', async () => {
    await ctx.dataSource.getRepository(Category).insert([
      { slug: 'sports', name: 'Esportes' },
      { slug: 'music', name: 'Música' },
      { slug: 'education', name: 'Educação' },
    ]);

    const res = await list().expect(200);
    const body = res.body as CategoryBody[];

    expect(body.map((c) => c.name)).toEqual(['Educação', 'Esportes', 'Música']);
    expect(body[0]).toEqual({
      id: expect.any(String) as string,
      slug: 'education',
      name: 'Educação',
    });
  });

  test('lista-vazia', async () => {
    const res = await list().expect(200);

    expect(res.body).toEqual([]);
  });

  test('throttle-videos', async () => {
    for (let i = 0; i < 60; i++) {
      await list().expect(200);
    }

    await list().expect(429);
  });

  test('modulo-inicializa', () => {
    expect(ctx.app.getHttpServer()).toBeDefined();
  });
});
