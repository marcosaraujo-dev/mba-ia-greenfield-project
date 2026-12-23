import { ApiProperty } from '@nestjs/swagger';

export class SignedUrlResponseDto {
  @ApiProperty({ description: 'Presigned GET URL (public storage endpoint)' })
  url: string;

  @ApiProperty({ example: '2026-12-16T12:00:00.000Z' })
  expiresAt: string;
}
