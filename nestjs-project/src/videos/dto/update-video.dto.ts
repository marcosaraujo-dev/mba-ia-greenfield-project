import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { VideoVisibility } from '../entities/video.entity';
import {
  VIDEO_DESCRIPTION_MAX_LENGTH,
  VIDEO_TITLE_MAX_LENGTH,
} from '../videos.constants';

const isPresent = (_: unknown, value: unknown): boolean => value !== undefined;
const isPresentAndNotNull = (_: unknown, value: unknown): boolean =>
  value !== undefined && value !== null;

export class UpdateVideoDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: VIDEO_TITLE_MAX_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf(isPresent)
  @IsString()
  @MinLength(1)
  @MaxLength(VIDEO_TITLE_MAX_LENGTH)
  title?: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    maxLength: VIDEO_DESCRIPTION_MAX_LENGTH,
    description: '`null` clears the description',
  })
  @ValidateIf(isPresentAndNotNull)
  @IsString()
  @MaxLength(VIDEO_DESCRIPTION_MAX_LENGTH)
  description?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'uuid',
    description:
      '`null` clears the category (rejected while the video is published)',
  })
  @ValidateIf(isPresentAndNotNull)
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({ enum: VideoVisibility })
  @ValidateIf(isPresent)
  @IsEnum(VideoVisibility)
  visibility?: VideoVisibility;
}
