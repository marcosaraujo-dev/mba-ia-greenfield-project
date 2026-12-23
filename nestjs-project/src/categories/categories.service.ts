import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CategoryResponseDto,
  toCategoryResponse,
} from './dto/category-response.dto';
import { Category } from './entities/category.entity';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
  ) {}

  async findAll(): Promise<CategoryResponseDto[]> {
    const rows = await this.categories.find({ order: { name: 'ASC' } });
    return rows.map(toCategoryResponse);
  }
}
