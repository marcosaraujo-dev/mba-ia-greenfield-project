import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { DomainExceptionFilter } from '../common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../common/filters/validation-exception.filter';
import { MailService } from '../mail/mail.service';
import { randomUUID } from 'node:crypto';
import { Channel } from '../channels/entities/channel.entity';
import { User } from '../users/entities/user.entity';
import {
  Video,
  VideoStatus,
  VideoVisibility,
} from '../videos/entities/video.entity';
import { generatePublicId } from '../videos/public-id.util';
import { StorageService } from '../storage/storage.service';
import { cleanAllTables } from './create-test-data-source';
import type { TestingModuleBuilder } from '@nestjs/testing';

export interface E2eContext {
  app: INestApplication<App>;
  dataSource: DataSource;
  throttlerStorage: ThrottlerStorageService;
}

/** Sobe o AppModule com os mesmos pipes/filtros globais do main.ts. */
export async function createE2eApp(
  customize?: (builder: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<E2eContext> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (customize) builder = customize(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(
    new DomainExceptionFilter(),
    new ValidationExceptionFilter(),
  );
  await app.init();
  return {
    app,
    dataSource: moduleRef.get(DataSource),
    throttlerStorage: moduleRef.get<ThrottlerStorageService>(ThrottlerStorage),
  };
}

/** Registra, confirma o e-mail e autentica; o registro cria o canal do usuário. */
export async function registerConfirmAndLogin(
  app: INestApplication<App>,
  email: string,
  password = 'password123',
): Promise<string> {
  const mail = app.get(MailService, { strict: false });
  let token = '';
  const spy = jest
    .spyOn(mail, 'sendConfirmationEmail')
    .mockImplementationOnce((_e, _n, t) => {
      token = t;
      return Promise.resolve();
    });
  await request(app.getHttpServer())
    .post('/auth/register')
    .send({ email, password });
  spy.mockRestore();
  await request(app.getHttpServer())
    .get('/auth/confirm-email')
    .query({ token });
  const res = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email, password });
  return (res.body as { access_token: string }).access_token;
}

/** Aborta multiparts abertos, limpa as tabelas e o throttler entre testes. */
export async function resetE2eState(ctx: E2eContext): Promise<void> {
  const storage = ctx.app.get(StorageService);
  const open = await ctx.dataSource.getRepository(Video).find({ where: {} });
  for (const video of open) {
    if (video.upload_id) {
      await storage
        .abortMultipartUpload(video.storage_key, video.upload_id)
        .catch(() => undefined);
    }
  }
  await cleanAllTables(ctx.dataSource);
  ctx.throttlerStorage.storage.clear();
}

/** POST /videos autenticado; devolve o publicId do rascunho criado. */
export async function initiateUpload(
  app: INestApplication<App>,
  token: string,
  sizeBytes = 150_000_000,
): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/videos')
    .set('Authorization', `Bearer ${token}`)
    .send({ filename: 'aula.mp4', contentType: 'video/mp4', sizeBytes })
    .expect(201);
  return (res.body as { publicId: string }).publicId;
}

export interface SeedVideoOptions {
  ownerEmail: string;
  status: VideoStatus;
  filename?: string;
  /** Quando true grava o objeto original e o thumbnail no storage. */
  withObjects?: boolean;
  sizeBytes?: number;
  title?: string;
  description?: string | null;
  category_id?: string | null;
  visibility?: VideoVisibility;
  published_at?: Date | null;
  custom_thumbnail_key?: string | null;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
}

/** Insere um vídeo direto no banco (e opcionalmente no storage) para os e2e de leitura. */
export async function seedVideo(
  ctx: E2eContext,
  options: SeedVideoOptions,
): Promise<Video> {
  const { ownerEmail, status, withObjects = false } = options;
  const filename = options.filename ?? 'aula.mp4';
  const sizeBytes = options.sizeBytes ?? 4096;
  const user = await ctx.dataSource
    .getRepository(User)
    .findOneByOrFail({ email: ownerEmail });
  const channel = await ctx.dataSource
    .getRepository(Channel)
    .findOneByOrFail({ user_id: user.id });
  const id = randomUUID();
  const repo = ctx.dataSource.getRepository(Video);
  const ready = status === VideoStatus.READY;
  const video = await repo.save(
    repo.create({
      id,
      public_id: generatePublicId(),
      channel_id: channel.id,
      title: options.title ?? 'aula',
      original_filename: filename,
      content_type: 'video/mp4',
      size_bytes: sizeBytes,
      status,
      error_reason: status === VideoStatus.ERROR ? 'NO_VIDEO_STREAM' : null,
      storage_key: `videos/${id}/original`,
      thumbnail_key: ready ? `videos/${id}/thumbnail.jpg` : null,
      duration_seconds: ready ? 3.2 : null,
      width: ready ? 320 : null,
      height: ready ? 240 : null,
      video_codec: ready ? 'h264' : null,
      audio_codec: ready ? 'aac' : null,
      bit_rate: ready ? 120000 : null,
      description: options.description ?? null,
      category_id: options.category_id ?? null,
      visibility: options.visibility ?? VideoVisibility.PUBLIC,
      published_at: options.published_at ?? null,
      custom_thumbnail_key: options.custom_thumbnail_key ?? null,
      view_count: options.view_count ?? 0,
      like_count: options.like_count ?? 0,
      comment_count: options.comment_count ?? 0,
    }),
  );
  if (withObjects) {
    const storage = ctx.app.get(StorageService);
    await storage.putObject(
      video.storage_key,
      Buffer.alloc(sizeBytes, 7),
      'video/mp4',
    );
    await storage.putObject(
      `videos/${id}/thumbnail.jpg`,
      Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      'image/jpeg',
    );
  }
  return video;
}
