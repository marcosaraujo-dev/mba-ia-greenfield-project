import { DataSource, Repository } from 'typeorm';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { isPgUniqueViolationOnColumn } from '../../common/database/pg-errors.util';
import { Category } from './category.entity';

describe('Category entity (integration)', () => {
  let dataSource: DataSource;
  let repository: Repository<Category>;

  beforeAll(async () => {
    dataSource = createTestDataSource([Category]);
    await dataSource.initialize();
    repository = dataSource.getRepository(Category);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  it('should fill id and created_at on insert', async () => {
    const saved = await repository.save(
      repository.create({ slug: 'music', name: 'Música' }),
    );

    expect(saved.id).toEqual(expect.any(String));
    expect(saved.created_at).toBeInstanceOf(Date);
  });

  it('should reject a duplicated slug with a unique violation', async () => {
    await repository.save(repository.create({ slug: 'music', name: 'Música' }));

    const error = await repository
      .save(repository.create({ slug: 'music', name: 'Outra' }))
      .catch((e: unknown) => e);

    expect(isPgUniqueViolationOnColumn(error, 'slug')).toBe(true);
  });

  it('should reject a null name', async () => {
    await expect(
      repository.save(
        repository.create({ slug: 'music', name: null as unknown as string }),
      ),
    ).rejects.toThrow();
  });

  it('should reject a slug longer than 50 characters', async () => {
    await expect(
      repository.save(
        repository.create({ slug: 'a'.repeat(51), name: 'Longo' }),
      ),
    ).rejects.toThrow();
  });
});
