import { DataSource, Repository } from 'typeorm';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { CategoriesService } from './categories.service';
import { Category } from './entities/category.entity';

describe('CategoriesService (integration)', () => {
  let dataSource: DataSource;
  let repository: Repository<Category>;
  let service: CategoriesService;

  beforeAll(async () => {
    dataSource = createTestDataSource([Category]);
    await dataSource.initialize();
    repository = dataSource.getRepository(Category);
    service = new CategoriesService(repository);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  it('should return categories ordered by name ascending', async () => {
    await repository.insert([
      { slug: 'sports', name: 'Esportes' },
      { slug: 'music', name: 'Música' },
      { slug: 'education', name: 'Educação' },
    ]);

    const result = await service.findAll();

    expect(result.map((c) => c.name)).toEqual([
      'Educação',
      'Esportes',
      'Música',
    ]);
    expect(Object.keys(result[0]).sort()).toEqual(['id', 'name', 'slug']);
  });

  it('should return an empty list when no category exists', async () => {
    await expect(service.findAll()).resolves.toEqual([]);
  });
});
