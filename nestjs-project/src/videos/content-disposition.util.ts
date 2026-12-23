// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const DIACRITICS = /[\u0300-\u036f]/g;
const NON_ASCII = /[^\x20-\x7e]/g;
const RFC5987_RESERVED = /['()*]/g;

function removeControlAndQuotes(filename: string): string {
  return filename.replace(CONTROL_CHARS, '').replace(/["\\]/g, '');
}

/**
 * Gera `attachment; filename="<ASCII>"; filename*=UTF-8''<codificado>`
 * (RFC 6266 / 5987), sem aspas, barras invertidas nem caracteres de controle.
 */
export function buildAttachmentDisposition(filename: string): string {
  const clean = removeControlAndQuotes(filename).trim() || 'video';
  const ascii = clean
    .normalize('NFD')
    .replace(DIACRITICS, '')
    .replace(NON_ASCII, '_');
  const encoded = encodeURIComponent(clean).replace(
    RFC5987_RESERVED,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
