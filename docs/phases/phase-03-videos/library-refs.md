---
libs:
  "@nestjs/bullmq":
    version: "^12.0.2"
    context7_id: "/nestjs/bull"
    fetched_at: "2026-12-15T15:05:00-03:00"
  "bullmq":
    version: "^6.7.14"
    context7_id: "/nestjs/bull"
    fetched_at: "2026-12-15T15:05:00-03:00"
  "@aws-sdk/client-s3":
    version: "^3.1190.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-15T15:05:00-03:00"
  "@aws-sdk/s3-request-presigner":
    version: "^3.1190.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-15T15:05:00-03:00"
  "@nestjs/throttler":
    version: "^6.5.0"
    context7_id: "/nestjs/throttler"
    fetched_at: "2026-12-15T15:05:00-03:00"
sources_mtime:
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-15T14:59:57-03:00"
---

# Library references — Phase 03

Cache of documentation fetched through context7 for the libraries decided in `docs/decisions/technical-decisions-phase-03-videos.md`. Versions for `@nestjs/bullmq`, `bullmq` and the AWS SDK packages are the latest on npm at research time (2026-12-15) and are installed in SI-03.1; `@nestjs/throttler` is the version already in `nestjs-project/package.json`.

### @nestjs/bullmq / bullmq (TD-01, TD-06, TD-09)

Source: context7 `/nestjs/bull`.

- Register the queue asynchronously with the project's config (the connection key in `@nestjs/bullmq` is `connection`, not `redis`):

```ts
BullModule.registerQueueAsync({
  name: 'emails',
  useFactory: (config: ConfigService) => ({
    connection: config.get('redis'),
    defaultJobOptions: { attempts: 3, backoff: { type: 'exponential' } },
  }),
  inject: [ConfigService],
})
```

- Producer: inject the queue with `@InjectQueue('name') private readonly queue: Queue` and call `queue.add('job-name', data, options)`. A stable `jobId` in the options is how the idempotent per-video job is enforced (TD-09).
- Consumer: a class decorated with `@Processor('name', { concurrency })` that extends `WorkerHost` and implements `process(job)`. An error thrown inside `process()` fails the job and it is retried according to `attempts`/`backoff` in `defaultJobOptions` (`3` attempts, exponential backoff, per the TD-09 revision).
- The Worker instance is available as `this.worker` only after `onModuleInit`-time registration (not in the constructor).
- Standalone worker entrypoint (TD-06) uses `NestFactory.createApplicationContext` with a module that registers only the processor; queue and Redis connections must be closed on shutdown (and in test `afterAll`) or Jest will not exit.

### @aws-sdk/client-s3 / @aws-sdk/s3-request-presigner (TD-02, TD-04, TD-05, TD-10)

Source: context7 `/aws/aws-sdk-js-v3`.

- Client for a local S3-compatible server: `new S3Client({ endpoint, forcePathStyle: true, region, credentials: { accessKeyId, secretAccessKey } })`. Two clients are needed (TD-05): one with the internal endpoint for server-side calls, one with the public endpoint used only for signing.
- Presigned URL: `getSignedUrl(client, command, { expiresIn })` with `UploadPartCommand` (parts) or `GetObjectCommand` (stream/download). Default expiry is 900 s; the project value is 3600 s (TD-02/TD-10 revisions). For download, pass `ResponseContentDisposition: 'attachment; filename=...'` in the `GetObjectCommand` input.
- Multipart: `CreateMultipartUploadCommand` → presigned `UploadPartCommand` per part → `ListPartsCommand` (resume, and the part/ETag list at completion) → `CompleteMultipartUploadCommand` with `MultipartUpload.Parts` sorted ascending by `PartNumber`, each with its `ETag`. Part numbers are 1–10,000.
- A browser reading the part `ETag` needs bucket CORS exposing the header; the chosen flow lets the server read parts via `ListParts`, so the client does not need to return ETags.
- `HeadObjectCommand` returns `ContentLength` for the post-completion size check (TD-02).
- `UploadPartCommand` accepts checksum fields (`ChecksumAlgorithm`, `ChecksumCRC32`, ...) if part integrity validation is added.

### @nestjs/throttler (TD-11)

Source: context7 `/nestjs/throttler`. Version in the repository: `^6.5.0`.

- With named throttlers, `@Throttle()` and `@SkipThrottle()` must receive an object keyed by throttler name, and every name used in a decorator must exist in the module configuration; a bare `@SkipThrottle()` skips only `default`.
- Module config with names: `ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 10 }, { name: 'videos', ttl: 60000, limit: 60 }])`, with `ThrottlerGuard` as `APP_GUARD` (already registered in `AuthModule`).
- Video routes would keep the guard but override: `@Throttle({ default: { limit: 60, ttl: 60000 } })` (or name-based), limit and ttl configurable through env (TD-11 revision: 60 requests per 60 s).
- `@Throttle()` changes only the fields it lists; `limit: 0` blocks a route entirely.
