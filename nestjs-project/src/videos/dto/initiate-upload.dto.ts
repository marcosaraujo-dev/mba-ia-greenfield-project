import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export class InitiateUploadDto {
  @ApiProperty({ example: 'minhas-ferias.mp4', maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  filename: string;

  @ApiProperty({ example: 'video/mp4', pattern: '^video/' })
  @IsString()
  @MaxLength(100)
  @Matches(/^video\//)
  contentType: string;

  @ApiProperty({ example: 104857600, minimum: 1 })
  @IsInt()
  @Min(1)
  sizeBytes: number;
}
