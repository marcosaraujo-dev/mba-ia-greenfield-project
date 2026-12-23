import { detectImageType } from './image-type.util';

describe('detectImageType', () => {
  it('should detect JPEG, PNG and WebP by magic number', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'image/jpeg',
    );
    expect(
      detectImageType(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
      ),
    ).toBe('image/png');
    expect(
      detectImageType(
        Buffer.concat([
          Buffer.from('RIFF'),
          Buffer.from([1, 0, 0, 0]),
          Buffer.from('WEBPVP8 '),
        ]),
      ),
    ).toBe('image/webp');
  });

  it('should return null for text, empty and RIFF files that are not WebP', () => {
    expect(detectImageType(Buffer.from('isto não é uma imagem'))).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
    expect(
      detectImageType(
        Buffer.concat([
          Buffer.from('RIFF'),
          Buffer.from([1, 0, 0, 0]),
          Buffer.from('WAVEfmt '),
        ]),
      ),
    ).toBeNull();
  });
});
