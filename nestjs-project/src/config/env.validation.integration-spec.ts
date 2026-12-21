import type { ValidationError } from 'joi';
import { envValidationSchema } from './env.validation';

const requiredEnv = {
  DB_USERNAME: 'user',
  DB_PASSWORD: 'pass',
  DB_NAME: 'db',
  JWT_SECRET: 'secret',
  JWT_REFRESH_SECRET: 'refresh-secret',
  STORAGE_ENDPOINT: 'http://minio:9000',
  STORAGE_PUBLIC_ENDPOINT: 'http://localhost:9000',
  STORAGE_ACCESS_KEY: 'key',
  STORAGE_SECRET_KEY: 'secret',
  STORAGE_BUCKET: 'bucket',
};

const validate = (env: Record<string, string>) =>
  envValidationSchema.validate(
    { ...requiredEnv, ...env },
    { allowUnknown: true, abortEarly: false },
  ) as { value: { SWAGGER_ENABLED: string }; error?: ValidationError };

describe('envValidationSchema — SWAGGER_ENABLED', () => {
  it('should reject SWAGGER_ENABLED with an invalid value', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'invalid' });
    expect(error).toBeDefined();
    expect(error!.message).toContain('SWAGGER_ENABLED');
  });

  it('should accept SWAGGER_ENABLED=true', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'true' });
    expect(error).toBeUndefined();
  });

  it('should accept SWAGGER_ENABLED=false', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'false' });
    expect(error).toBeUndefined();
  });

  it('should apply default false when SWAGGER_ENABLED is not set', () => {
    const { value, error } = validate({});
    expect(error).toBeUndefined();
    expect(value.SWAGGER_ENABLED).toBe('false');
  });
});

describe('envValidationSchema — storage, redis e vídeos', () => {
  const storageEnv = {
    STORAGE_ENDPOINT: 'http://minio:9000',
    STORAGE_PUBLIC_ENDPOINT: 'http://localhost:9000',
    STORAGE_ACCESS_KEY: 'key',
    STORAGE_SECRET_KEY: 'secret',
    STORAGE_BUCKET: 'bucket',
  };

  const validateStorage = (env: Record<string, string>) =>
    envValidationSchema.validate(
      { ...requiredEnv, ...env },
      { allowUnknown: true, abortEarly: false },
    ) as {
      value: Record<string, string | number>;
      error?: ValidationError;
    };

  it('should fail citing STORAGE_BUCKET when it is missing', () => {
    const withoutBucket: Record<string, string> = { ...requiredEnv };
    delete withoutBucket.STORAGE_BUCKET;
    const { error } = envValidationSchema.validate(withoutBucket, {
      allowUnknown: true,
      abortEarly: false,
    });
    expect(error).toBeDefined();
    expect(error!.message).toContain('STORAGE_BUCKET');
  });

  it('should reject a non-URI storage endpoint', () => {
    const { error } = validateStorage({
      ...storageEnv,
      STORAGE_ENDPOINT: 'not a uri',
    });
    expect(error).toBeDefined();
    expect(error!.message).toContain('STORAGE_ENDPOINT');
  });

  it('should apply defaults for the optional variables', () => {
    const { value, error } = validateStorage(storageEnv);
    expect(error).toBeUndefined();
    expect(value.VIDEO_MAX_SIZE_BYTES).toBe(10737418240);
    expect(value.VIDEO_PART_SIZE_BYTES).toBe(67108864);
    expect(value.VIDEO_URL_EXPIRATION_SECONDS).toBe(3600);
    expect(value.VIDEO_THROTTLE_LIMIT).toBe(60);
    expect(value.VIDEO_THROTTLE_TTL_SECONDS).toBe(60);
    expect(value.REDIS_HOST).toBe('redis');
    expect(value.REDIS_PORT).toBe(6379);
  });

  it('should reject an invalid numeric value', () => {
    const { error } = validateStorage({
      ...storageEnv,
      VIDEO_PART_SIZE_BYTES: 'abc',
    });
    expect(error).toBeDefined();
    expect(error!.message).toContain('VIDEO_PART_SIZE_BYTES');
  });
});
