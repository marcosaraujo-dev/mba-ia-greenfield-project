import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { CategoriesService } from './categories.service';
import { CategoryResponseDto } from './dto/category-response.dto';

@ApiTags('categories')
@SkipThrottle({ default: true })
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'List the platform categories',
    description: 'Public read-only list ordered by name.',
  })
  @ApiResponse({
    status: 200,
    description: 'Categories ordered by name',
    type: CategoryResponseDto,
    isArray: true,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    type: ApiErrorEnvelope,
  })
  findAll(): Promise<CategoryResponseDto[]> {
    return this.categoriesService.findAll();
  }
}
