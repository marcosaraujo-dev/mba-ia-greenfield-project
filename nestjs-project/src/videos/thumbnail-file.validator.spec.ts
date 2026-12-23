import { ThumbnailFileValidator } from './thumbnail-file.validator';

describe('ThumbnailFileValidator', () => {
  const validator = new ThumbnailFileValidator();
  const file = (buffer: Buffer, mimetype = 'image/png') =>
    ({ buffer, mimetype }) as Express.Multer.File;

  it('should accept a real PNG even with a wrong client mimetype', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    expect(validator.isValid(file(png, 'text/plain'))).toBe(true);
  });

  it('should reject text sent with an image mimetype', () => {
    expect(validator.isValid(file(Buffer.from('texto'), 'image/png'))).toBe(
      false,
    );
  });

  it('should reject a missing file', () => {
    expect(validator.isValid(undefined)).toBe(false);
  });
});
