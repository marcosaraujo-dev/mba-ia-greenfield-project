import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createTestDataSource } from '../test/create-test-data-source';
import { CategoriesController } from './categories.controller';
import { CategoriesModule } from './categories.module';
import { CategoriesService } from './categories.service';
import { Category } from './entities/category.entity';

describe('CategoriesModule', () => {
  it('should compile and provide CategoriesService and CategoriesController', async () => {
    const module = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot(createTestDataSource([Category]).options),
        CategoriesModule,
      ],
    }).compile();

    expect(module.get(CategoriesService)).toBeDefined();
    expect(module.get(CategoriesController)).toBeDefined();
    await module.close();
  }, 30000);
});
