import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  CHANNEL_DESCRIPTION_MAX_LENGTH,
  CHANNEL_NAME_MAX_LENGTH,
  CHANNEL_NICKNAME_PATTERN,
} from '../channels.constants';

const isPresent = (_: unknown, value: unknown): boolean => value !== undefined;
const isPresentAndNotNull = (_: unknown, value: unknown): boolean =>
  value !== undefined && value !== null;

export class UpdateChannelDto {
  @ApiPropertyOptional({
    description:
      'Trimmed and lower-cased; 3 to 50 characters from a-z, 0-9 and _',
    pattern: CHANNEL_NICKNAME_PATTERN.source,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @ValidateIf(isPresent)
  @IsString()
  @Matches(CHANNEL_NICKNAME_PATTERN)
  nickname?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: CHANNEL_NAME_MAX_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf(isPresent)
  @IsString()
  @MinLength(1)
  @MaxLength(CHANNEL_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    maxLength: CHANNEL_DESCRIPTION_MAX_LENGTH,
    description: '`null` clears the description',
  })
  @ValidateIf(isPresentAndNotNull)
  @IsString()
  @MaxLength(CHANNEL_DESCRIPTION_MAX_LENGTH)
  description?: string | null;
}
