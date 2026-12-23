import { DataSource } from 'typeorm';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { Category } from '../../categories/entities/category.entity';
import { CATEGORY_SEED, seedCategories } from './categories.seed';

describe('seedCategories (integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = createTestDataSource([Category]);
    await dataSource.initialize();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  it('should insert the 10 initial categories into an empty table', async () => {
    await seedCategories(dataSource);

    const rows = await dataSource
      .getRepository(Category)
      .find({ order: { slug: 'ASC' } });
    expect(rows).toHaveLength(CATEGORY_SEED.length);
    expect(rows).toHaveLength(10);
    expect(rows.find((c) => c.slug === 'music')?.name).toBe('Música');
    expect(rows.find((c) => c.slug === 'education')?.name).toBe('Educação');
  });

  it('should not duplicate rows on a second run', async () => {
    await seedCategories(dataSource);
    await seedCategories(dataSource);

    expect(await dataSource.getRepository(Category).count()).toBe(10);
  });

  it('should keep existing rows untouched (DO NOTHING on conflict)', async () => {
    await dataSource
      .getRepository(Category)
      .insert({ slug: 'music', name: 'Personalizado' });

    await seedCategories(dataSource);

    const music = await dataSource
      .getRepository(Category)
      .findOneByOrFail({ slug: 'music' });
    expect(music.name).toBe('Personalizado');
    expect(await dataSource.getRepository(Category).count()).toBe(10);
  });
});
