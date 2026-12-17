import { registerAs } from '@nestjs/config';

const DEFAULT_MAX_SIZE_BYTES = 10_737_418_240; // 10 GiB
const DEFAULT_PART_SIZE_BYTES = 67_108_864; // 64 MiB
const DEFAULT_URL_EXPIRATION_SECONDS = 3600;
const DEFAULT_THROTTLE_LIMIT = 60;
const DEFAULT_THROTTLE_TTL_SECONDS = 60;

export default registerAs('videos', () => ({
  maxSizeBytes: parseInt(
    process.env.VIDEO_MAX_SIZE_BYTES || String(DEFAULT_MAX_SIZE_BYTES),
    10,
  ),
  partSizeBytes: parseInt(
    process.env.VIDEO_PART_SIZE_BYTES || String(DEFAULT_PART_SIZE_BYTES),
    10,
  ),
  urlExpirationSeconds: parseInt(
    process.env.VIDEO_URL_EXPIRATION_SECONDS ||
      String(DEFAULT_URL_EXPIRATION_SECONDS),
    10,
  ),
  throttleLimit: parseInt(
    process.env.VIDEO_THROTTLE_LIMIT || String(DEFAULT_THROTTLE_LIMIT),
    10,
  ),
  throttleTtlSeconds: parseInt(
    process.env.VIDEO_THROTTLE_TTL_SECONDS ||
      String(DEFAULT_THROTTLE_TTL_SECONDS),
    10,
  ),
}));
