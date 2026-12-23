import { FileValidator } from '@nestjs/common';
import { detectImageType } from './image-type.util';

/**
 * Aceita somente JPEG, PNG ou WebP, detectados pelos bytes do arquivo (magic
 * number) — o `Content-Type` e o nome enviados pelo cliente são ignorados.
 */
export class ThumbnailFileValidator extends FileValidator<
  Record<string, never>,
  Express.Multer.File
> {
  constructor() {
    super({});
  }

  isValid(file?: Express.Multer.File): boolean {
    return !!file?.buffer && detectImageType(file.buffer) !== null;
  }

  buildErrorMessage(): string {
    return 'Validation failed (expected a JPEG, PNG or WebP image)';
  }
}
