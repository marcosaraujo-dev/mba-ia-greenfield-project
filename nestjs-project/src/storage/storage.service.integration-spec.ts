import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { HeadBucketCommand } from '@aws-sdk/client-s3';
import storageConfig from '../config/storage.config';
import { STORAGE_INTERNAL_CLIENT } from './storage.constants';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';
import { buildAttachmentDisposition } from '../videos/content-disposition.util';
import { presignedRequest as request } from '../test/presigned-http';
import type { HttpResult } from '../test/presigned-http';
import type { S3Client } from '@aws-sdk/client-s3';
import type { TestingModule } from '@nestjs/testing';

const FIVE_MIB = 5 * 1024 * 1024;

describe('StorageService (integration, MinIO real)', () => {
  let module: TestingModule;
  let storage: StorageService;
  const createdKeys: string[] = [];
  const runId = Date.now();

  async function uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    data: Buffer,
  ): Promise<HttpResult> {
    const url = await storage.getPresignedUploadPartUrl(
      key,
      uploadId,
      partNumber,
      300,
    );
    return request(url, 'PUT', { 'Content-Length': String(data.length) }, data);
  }

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ load: [storageConfig], ignoreEnvFile: true }),
        StorageModule,
      ],
    }).compile();
    await module.init();
    storage = module.get(StorageService);
  }, 30000);

  afterAll(async () => {
    for (const key of createdKeys) {
      await storage.deleteObject(key);
    }
    await module.close();
  });

  it('should complete a multipart upload via presigned PUT URLs', async () => {
    const key = `test/${runId}/multipart`;
    createdKeys.push(key);
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    const part1 = Buffer.alloc(FIVE_MIB, 1);
    const part2 = Buffer.alloc(1024, 2);

    expect((await uploadPart(key, uploadId, 1, part1)).status).toBe(200);
    expect((await uploadPart(key, uploadId, 2, part2)).status).toBe(200);

    const parts = await storage.listParts(key, uploadId);
    expect(parts.map((p) => [p.partNumber, p.size])).toEqual([
      [1, FIVE_MIB],
      [2, 1024],
    ]);

    await storage.completeMultipartUpload(key, uploadId, [...parts].reverse());
    const head = await storage.headObject(key);
    expect(head.contentLength).toBe(FIVE_MIB + 1024);
  }, 30000);

  it('should serve Range requests with 206 and Content-Range', async () => {
    const key = `test/${runId}/range`;
    createdKeys.push(key);
    await storage.putObject(key, Buffer.alloc(500, 7), 'video/mp4');

    const url = await storage.getPresignedGetUrl(key, 300);
    const res = await request(url, 'GET', { Range: 'bytes=0-99' });

    expect(res.status).toBe(206);
    expect(res.headers['content-range']).toBe('bytes 0-99/500');
    expect(res.body.length).toBe(100);
  });

  it('should answer with Content-Disposition attachment and the filename', async () => {
    const key = `test/${runId}/download`;
    createdKeys.push(key);
    await storage.putObject(key, Buffer.from('abc'), 'video/mp4');

    const url = await storage.getPresignedGetUrl(
      key,
      300,
      buildAttachmentDisposition('meu video.mp4'),
    );
    const res = await request(url, 'GET');

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.headers['content-disposition']).toContain('meu%20video.mp4');
  });

  it('should sign presigned URLs with the public endpoint host', async () => {
    const url = await storage.getPresignedGetUrl('any/key', 300);
    const publicHost = new URL(process.env.STORAGE_PUBLIC_ENDPOINT as string)
      .host;
    expect(new URL(url).host).toBe(publicHost);

    const internalUrl = await storage.getInternalGetUrl('any/key', 300);
    const internalHost = new URL(process.env.STORAGE_ENDPOINT as string).host;
    expect(new URL(internalUrl).host).toBe(internalHost);
  });

  it('should stop honoring a presigned URL after expiresIn', async () => {
    const key = `test/${runId}/expiring`;
    createdKeys.push(key);
    await storage.putObject(key, Buffer.from('abc'), 'video/mp4');

    const url = await storage.getPresignedGetUrl(key, 1);
    expect((await request(url, 'GET')).status).toBe(200);
    await new Promise((r) => setTimeout(r, 2500));
    expect((await request(url, 'GET')).status).toBe(403);
  });

  it('should reject parts and listParts after abortMultipartUpload', async () => {
    const key = `test/${runId}/aborted`;
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    await storage.abortMultipartUpload(key, uploadId);

    const res = await uploadPart(key, uploadId, 1, Buffer.alloc(10));
    expect(res.status).toBe(404);
    await expect(storage.listParts(key, uploadId)).rejects.toThrow();
  });

  it('should paginate listParts across more than one page', async () => {
    const key = `test/${runId}/paged`;
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    for (let n = 1; n <= 3; n++) {
      await uploadPart(key, uploadId, n, Buffer.alloc(FIVE_MIB, n));
    }
    const parts = await storage.listParts(key, uploadId);
    expect(parts.map((p) => p.partNumber)).toEqual([1, 2, 3]);
    await storage.abortMultipartUpload(key, uploadId);
  }, 30000);

  it('should create a missing bucket on init and be idempotent', async () => {
    const original = process.env.STORAGE_BUCKET;
    const bucket = `test-bucket-${runId}`;
    process.env.STORAGE_BUCKET = bucket;
    const mod = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ load: [storageConfig], ignoreEnvFile: true }),
        StorageModule,
      ],
    }).compile();
    try {
      await mod.init();
      await mod.get(StorageService).ensureBucket();
      const client = mod.get<S3Client>(STORAGE_INTERNAL_CLIENT);
      await expect(
        client.send(new HeadBucketCommand({ Bucket: bucket })),
      ).resolves.toBeDefined();
    } finally {
      await mod.close();
      process.env.STORAGE_BUCKET = original;
    }
  }, 30000);
});
