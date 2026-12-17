import { getQueueToken } from '@nestjs/bullmq';
import request from 'supertest';
import { Video, VideoStatus } from '../src/videos/entities/video.entity';
import { StorageService } from '../src/storage/storage.service';
import { presignedRequest } from '../src/test/presigned-http';
import { VIDEO_PROCESSING_QUEUE } from '../src/videos/video-processing.constants';
import {
  createE2eApp,
  initiateUpload,
  registerConfirmAndLogin,
  resetE2eState,
} from '../src/test/e2e-app';
import type { Queue } from 'bullmq';
import type { E2eContext } from '../src/test/e2e-app';

interface CompleteBody {
  publicId?: string;
  status?: string;
  error?: string;
}

const SIZE = 2048;

describe('videos-complete-upload', () => {
  let ctx: E2eContext;
  let token: string;
  let queue: Queue;

  const complete = (publicId: string, auth: string | null = token) => {
    const req = request(ctx.app.getHttpServer()).post(
      `/videos/${publicId}/upload/complete`,
    );
    return auth ? req.set('Authorization', `Bearer ${auth}`) : req;
  };

  async function uploadAllParts(publicId: string): Promise<void> {
    const urls = await request(ctx.app.getHttpServer())
      .post(`/videos/${publicId}/upload/part-urls`)
      .set('Authorization', `Bearer ${token}`)
      .send({ partNumbers: [1] })
      .expect(200);
    const data = Buffer.alloc(SIZE, 4);
    await presignedRequest(
      (urls.body as { urls: Array<{ url: string }> }).urls[0].url,
      'PUT',
      { 'Content-Length': String(data.length) },
      data,
    );
  }

  const videoOf = (publicId: string) =>
    ctx.dataSource
      .getRepository(Video)
      .findOneByOrFail({ public_id: publicId });

  beforeAll(async () => {
    ctx = await createE2eApp();
    queue = ctx.app.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE));
  });

  afterAll(async () => {
    await queue.obliterate({ force: true });
    await resetE2eState(ctx);
    await ctx.app.close();
  });

  beforeEach(async () => {
    await queue.obliterate({ force: true });
    await resetE2eState(ctx);
    token = await registerConfirmAndLogin(ctx.app, 'owner@example.com');
    ctx.throttlerStorage.storage.clear();
  });

  test('concluir-feliz', async () => {
    const publicId = await initiateUpload(ctx.app, token, SIZE);
    await uploadAllParts(publicId);

    const res = await complete(publicId).expect(202);

    expect(res.body).toEqual({ publicId, status: 'processing' });
    const video = await videoOf(publicId);
    expect(video.upload_id).toBeNull();
    const job = await queue.getJob(`process-video-${video.id}`);
    expect(job?.name).toBe('process-video');
    expect(job?.data).toEqual({ videoId: video.id });
  });

  test('partes-faltando', async () => {
    const publicId = await initiateUpload(ctx.app, token, SIZE);

    const res = await complete(publicId).expect(409);

    expect((res.body as CompleteBody).error).toBe('VIDEO_UPLOAD_INCOMPLETE');
    expect((await videoOf(publicId)).status).toBe(VideoStatus.DRAFT);
  });

  test('tamanho-divergente', async () => {
    const publicId = await initiateUpload(ctx.app, token, SIZE);
    await uploadAllParts(publicId);
    jest
      .spyOn(ctx.app.get(StorageService), 'headObject')
      .mockResolvedValueOnce({ contentLength: SIZE + 1 });

    const res = await complete(publicId).expect(422);

    expect((res.body as CompleteBody).error).toBe('VIDEO_SIZE_MISMATCH');
    const video = await videoOf(publicId);
    expect(video.status).toBe(VideoStatus.ERROR);
    expect(video.error_reason).toBe('SIZE_MISMATCH');
  });

  test('fila-indisponivel-e-retentativa', async () => {
    const publicId = await initiateUpload(ctx.app, token, SIZE);
    await uploadAllParts(publicId);
    jest.spyOn(queue, 'add').mockRejectedValueOnce(new Error('redis down'));

    const failed = await complete(publicId).expect(503);

    expect((failed.body as CompleteBody).error).toBe('VIDEO_ENQUEUE_FAILED');
    expect((await videoOf(publicId)).status).toBe(VideoStatus.DRAFT);
    await complete(publicId).expect(202);
  });

  test('idempotencia', async () => {
    const publicId = await initiateUpload(ctx.app, token, SIZE);
    await uploadAllParts(publicId);
    await complete(publicId).expect(202);

    const res = await complete(publicId).expect(409);

    expect((res.body as CompleteBody).error).toBe('VIDEO_UPLOAD_NOT_ACTIVE');
    expect(await queue.getJobCountByTypes('waiting', 'delayed')).toBe(1);
  });

  test('nao-dono-e-sem-token', async () => {
    const publicId = await initiateUpload(ctx.app, token, SIZE);
    const other = await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();

    await complete(publicId, other).expect(404);
    await complete(publicId, null).expect(401);
  });
});
