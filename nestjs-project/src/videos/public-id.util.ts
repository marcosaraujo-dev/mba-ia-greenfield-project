import { randomBytes } from 'node:crypto';

const PUBLIC_ID_BYTES = 8;

/** 8 bytes aleatórios em base64url = 11 caracteres. */
export function generatePublicId(): string {
  return randomBytes(PUBLIC_ID_BYTES).toString('base64url');
}
