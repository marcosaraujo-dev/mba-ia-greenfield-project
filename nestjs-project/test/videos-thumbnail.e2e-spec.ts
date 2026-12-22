import request from 'supertest';
import { Video, VideoStatus } from '../src/videos/entities/video.entity';
import { StorageService } from '../src/storage/storage.service';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
  seedVideo,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface DetailBody {
  thumbnail: { url: string; expiresAt: string } | null;
  error?: string;
}

const OWNER = 'owner@example.com';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from('JFIF\0'),
  Buffer.alloc(32, 1),
  Buffer.from([0xff, 0xd9]),
]);

describe('videos-thumbnail', () => {
  let ctx: E2eContext;
  let token: string;
  let storage: StorageService;

  const put = (
    publicId: string,
    file: Buffer | null,
    filename = 'foto.png',
    auth: string | null = token,
  ) => {
    const req = request(ctx.app.getHttpServer()).put(
      `/videos/${publicId}/thumbnail`,
    );
    if (auth) req.set('Authorization', `Bearer ${auth}`);
    return file ? req.attach('file', file, filename) : req.field('x', 'y');
  };
  const exists = async (key: string): Promise<boolean> =>
    storage
      .headObject(key)
      .then(() => true)
      .catch(() => false);
  const stored = (id: string) =>
    ctx.dataSource.getRepository(Video).findOneByOrFail({ id });

  beforeAll(async () => {
    ctx = await createE2eApp();
    storage = ctx.app.get(StorageService);
  });

  afterAll(async () => {
    await resetE2eState(ctx);
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetE2eState(ctx);
    token = await registerConfirmAndLogin(ctx.app, OWNER);
    ctx.throttlerStorage.storage.clear();
  });

  test('png-valido', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });

    const res = await put(video.public_id, PNG).expect(200);

    const key = `videos/${video.id}/thumbnail-custom.png`;
    expect((res.body as DetailBody).thumbnail?.url).toContain(key);
    expect(await exists(key)).toBe(true);
    expect((await stored(video.id)).custom_thumbnail_key).toBe(key);
  });

  test('thumbnail-gerada-preservada', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
      withObjects: true,
    });

    await put(video.public_id, PNG).expect(200);

    expect((await stored(video.id)).thumbnail_key).toBe(video.thumbnail_key);
    expect(await exists(video.thumbnail_key as string)).toBe(true);
  });

  test('troca-de-extensao', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });
    const pngKey = `videos/${video.id}/thumbnail-custom.png`;
    const jpgKey = `videos/${video.id}/thumbnail-custom.jpg`;

    await put(video.public_id, PNG).expect(200);
    await put(video.public_id, JPEG, 'foto.jpeg').expect(200);

    expect((await stored(video.id)).custom_thumbnail_key).toBe(jpgKey);
    expect(await exists(jpgKey)).toBe(true);
    expect(await exists(pngKey)).toBe(false);
  });

  test('conteudo-invalido', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });

    await put(video.public_id, Buffer.from('não sou uma imagem')).expect(422);

    expect((await stored(video.id)).custom_thumbnail_key).toBeNull();
    expect(await exists(`videos/${video.id}/thumbnail-custom.png`)).toBe(false);
  });

  test('tamanho-e-ausencia', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });
    const big = Buffer.concat([PNG, Buffer.alloc(2_097_152 + 1 - PNG.length)]);
    expect(big.length).toBe(2_097_153);

    await put(video.public_id, big).expect(413);
    await put(video.public_id, null).expect(422);
  });

  test('nao-dono-e-sem-token', async () => {
    const video = await seedVideo(ctx, {
      ownerEmail: OWNER,
      status: VideoStatus.READY,
    });
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    const foreign = await put(video.public_id, PNG, 'foto.png', other).expect(
      404,
    );
    const missing = await put('does-not-exist', PNG).expect(404);

    expect((foreign.body as DetailBody).error).toBe('VIDEO_NOT_FOUND');
    expect(missing.body).toEqual(foreign.body);
    await put(video.public_id, PNG, 'foto.png', null).expect(401);
    expect((await stored(video.id)).custom_thumbnail_key).toBeNull();
  });
});
