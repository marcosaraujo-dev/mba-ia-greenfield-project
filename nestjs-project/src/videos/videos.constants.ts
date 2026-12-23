/** Tamanho máximo da thumbnail customizada: 2 MiB. */
export const THUMBNAIL_MAX_BYTES = 2_097_152;

/** Extensão da chave no storage para cada tipo de imagem aceito. */
export const THUMBNAIL_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const VIDEO_TITLE_MAX_LENGTH = 255;
export const VIDEO_DESCRIPTION_MAX_LENGTH = 5000;
