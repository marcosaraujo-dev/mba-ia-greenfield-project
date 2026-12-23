export type DetectedImageType = 'image/jpeg' | 'image/png' | 'image/webp';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

function startsWith(buffer: Buffer, signature: number[], offset = 0): boolean {
  return signature.every((byte, i) => buffer[offset + i] === byte);
}

/**
 * Detecta JPEG, PNG ou WebP pelos primeiros bytes do arquivo, ignorando o
 * `Content-Type` e o nome enviados pelo cliente.
 */
export function detectImageType(buffer: Buffer): DetectedImageType | null {
  if (startsWith(buffer, JPEG_SIGNATURE)) return 'image/jpeg';
  if (startsWith(buffer, PNG_SIGNATURE)) return 'image/png';
  const isRiff = buffer.subarray(0, 4).toString('latin1') === 'RIFF';
  if (isRiff && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}
