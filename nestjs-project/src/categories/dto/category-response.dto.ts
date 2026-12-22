import { ApiProperty } from '@nestjs/swagger';
import type { Category } from '../entities/category.entity';

export class CategoryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ example: 'music' })
  slug: string;
  @ApiProperty({ example: 'Música' })
  name: string;
}

export function toCategoryResponse(category: Category): CategoryResponseDto {
  return { id: category.id, slug: category.slug, name: category.name };
}
