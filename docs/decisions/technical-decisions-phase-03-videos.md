---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-15
scope_description: "Backend for video upload (up to 10GB) and processing: object storage, background queue and worker, upload protocol, draft pre-registration, metadata/thumbnail extraction, unique URL, streaming and download."
---

# Technical Decisions — Phase 03: Upload e Processamento de Vídeos

_Subprojects in scope:_

- `nestjs-project/` — backend that delivers the videos module, storage integration, queue producer, the worker entrypoint and the infra services (object storage, queue broker, worker, FFmpeg) in `compose.yaml`.
- `next-frontend/` — out of scope for this phase (backend-only, decided by the user for this challenge). No TD in this document; the upload/player screens belong to a later frontend effort.

**Inherited decisions (not reopened):** `@nestjs/config` + Joi + `registerAs` namespaces (phase-01 TD-01..TD-04); custom `DomainException` + exception filters (phase-02 TD-07); `class-validator` DTOs (phase-02 TD-06); global `@nestjs/throttler` (phase-02 TD-08); custom `JwtAuthGuard` with `@Public()` opt-out (phase-02 TD-02).

**Facts gathered during research (traceable sources):**

- Docker Hub images `minio/minio`, `minio/mc` and `quay.io/minio/minio` failed to pull on the development machine (tested 2026-12-15); `pgsty/minio`, `pgsty/mc` and `cgr.dev/chainguard/minio` pulled successfully. Context: the community MinIO project was archived and its images removed — <https://www.stablebuild.com/blog/minio-images-disappeared-from-docker-hub>, <https://pinggy.io/blog/minio_archived_self_hosted_s3_alternatives/>. Object storage remains S3-compatible (`docs/project-plan.md`, architecture diagram: "S3 or MinIO").
- `fluent-ffmpeg` is deprecated (npm), so it is not offered as a recommended option.
- `ThrottlerGuard` is registered as a global `APP_GUARD` in `nestjs-project/src/auth/auth.module.ts` with `ThrottlerModule.forRoot([{ ttl: 60000, limit: 10 }])` (10 requests per 60 s per client).
- A presigned S3 URL is signed together with its host, so the host used to sign must be the host the client reaches. Inside Compose the storage is `minio:9000`; from outside Docker (and from the browser) it is not resolvable. Two endpoints are therefore needed (see TD-05).
- `@nestjs/bullmq` 12.0.2 accepts NestJS 10/11/12 peer ranges; `bullmq` 6.7.14 and `@aws-sdk/client-s3` 3.1190.0 were the latest on npm at research time. Versions are confirmed in `/plan-resolve` via context7.
- AWS SDK v3 (context7 `/aws/aws-sdk-js-v3`): `UploadPartCommand` can be presigned with `getSignedUrl` (default expiry 900 s); `CompleteMultipartUpload` requires the part list ordered by `PartNumber`, each with its `ETag`; a browser reading the part `ETag` needs bucket CORS to expose it.
- `@nestjs/bullmq` (context7 `/nestjs/bull`): processors extend `WorkerHost` with `@Processor('queue')`; an error thrown in `process()` fails the job and it is retried per `attempts`/`backoff` in `defaultJobOptions`.
- `docs/project-plan.md` (Fase 03 overview and the architecture diagram) say "Upload de arquivos grandes sem travar o sistema", and the diagram has `Frontend → Streams → Storage` and a separate `Video Worker` container fed by a `Message Queue (TBD)`.

---

## TD-01: Background Queue Technology

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** The architecture diagram leaves the queue as "TBD". The queue delivers video-processing jobs from the API to the worker, with retry and failure handling. This is the main stack decision of the phase; the queue broker also becomes a new Compose service (or reuses Postgres).

**Options:**

### Option A: BullMQ + Redis (`@nestjs/bullmq`)
- Redis-backed queue with the official NestJS integration (`@Processor`, `WorkerHost`, `BullModule.registerQueue`). Retry, exponential backoff, job ids for idempotency and failed-job retention are built in.
- **Pros:** first-class NestJS support; mature retry/backoff/idempotent-id features; small Redis container; Redis is a free, allowed technology.
- **Cons:** adds a new stateful service (Redis); jobs live outside PostgreSQL, so enqueue and DB write are not atomic (needs a reconciliation story, see TD-09); tests must close queue/worker/Redis connections or Jest hangs.

### Option B: pg-boss (queue on PostgreSQL)
- Queue tables inside the existing PostgreSQL 17. No new service; jobs can be enqueued in the same transaction as the video row.
- **Pros:** zero new infrastructure; transactional enqueue; one backup/restore target.
- **Cons:** no official NestJS module (custom provider/worker wiring); extra polling load and tables in the application database; less common in the NestJS ecosystem.

### Option C: RabbitMQ (`@nestjs/microservices` RMQ or `amqplib`)
- Dedicated AMQP broker with explicit acks and dead-letter exchanges.
- **Pros:** strong delivery semantics, DLX, decouples producers and consumers across languages.
- **Cons:** heaviest option for a single job type; retry/backoff must be modelled with DLX/TTL; more Compose config and operational surface.

**Recommendation:** Option A (BullMQ + Redis) — it has the official NestJS integration and built-in retry/backoff/job-id idempotency that the failure handling in TD-09 needs; the cost is one extra container. pg-boss is a valid zero-infra alternative if the user prefers fewer services.

**Decision:** A (accepted as recommended)
**Libraries:** `@nestjs/bullmq`, `bullmq`

---

## TD-02: Large-File Upload Protocol (up to 10GB) and Resumability

**Scope:** Cross-layer

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance

**Context:** Uploading 10GB through the API process would hold connections, memory and bandwidth for a long time and affects every other request. The upload handshake lives on both sides: the API issues the instructions, the client sends the bytes. The `docs/project-plan.md` also expects upload to survive connection failures (resume). The 10GB limit must be a configurable value and be enforced server-side (the first byte is not trusted).

**Options:**

### Option A: S3 multipart upload with presigned part URLs, direct to storage
- API: `initiate` (creates the draft video, calls `CreateMultipartUpload`, returns `uploadId` + part size + part count), `sign parts` (batch of presigned `UploadPart` URLs), `list parts` (`ListParts`, to resume), `complete` (server lists the parts itself, then `CompleteMultipartUpload`), `abort`. The client PUTs each part straight to storage.
- **Pros:** the 10GB never crosses the API; failed parts are retried individually and resume uses `ListParts` (source of truth is the storage, not the client); no ETag/CORS dependence if `complete` reads parts via `ListParts`; matches the diagram (`Frontend → Storage`).
- **Cons:** the client must implement the part loop; the declared size is only declared, so the server must verify it after completion (`HeadObject`); needs a lifecycle for abandoned multipart uploads; presigned URLs need the public endpoint (TD-05).

### Option B: tus resumable protocol (`@tus/server` / `tusd`)
- Standard open protocol for resumable uploads, with its own server in front of the S3 store.
- **Pros:** resumability and client libraries are standardized; many ready clients.
- **Cons:** one more server component and protocol to host; the bytes flow through the tus server (API or sidecar); duplicates what S3 multipart already offers natively.

### Option C: Stream the file through the API (`multipart/form-data` → S3, e.g. `@aws-sdk/lib-storage` `Upload`)
- API receives the stream and pipes it to storage.
- **Pros:** simplest client (one POST); the API can check size/type as bytes arrive.
- **Cons:** the API process carries the entire 10GB transfer (bandwidth, sockets, timeouts, reverse-proxy limits); no native resume; conflicts with "sem impacto na performance".

**Recommendation:** Option A — it keeps the 10GB off the API and gives resume for free from the storage's own part ledger. Suggested parameters (limits, to confirm): part size 64 MiB (160 parts for 10 GiB, far below the 10,000-part S3 limit and above the 5 MiB minimum), maximum file size `10 GiB` configured through env, declared size recorded at `initiate` and verified with `HeadObject` after completion.

**Decision:** A (accepted as recommended)

**Revisions:**
- 2026-12-15 — Parameters fixed: maximum file size 10 GiB (10,737,418,240 bytes), part size 64 MiB, presigned part-URL expiry 1 hour. Rationale: the plan bullet says "10GB" without a unit; values confirmed by the user in /plan-resolve (AMB-1).

---

## TD-03: Processing Trigger After Upload

**Scope:** Backend

**Capability:** Processamento automático do vídeo após upload (extração de duração e metadados)

**Context:** The worker must start only when the upload is complete and verified. Something has to turn "storage has the object" into "a job is on the queue".

**Options:**

### Option A: Explicit `complete` endpoint enqueues the job
- The client calls `complete`; the API completes the multipart upload, verifies size, moves the video to `processing`, and publishes the job.
- **Pros:** one place with authorization, validation and the state transition; works identically with any S3-compatible storage; easy to test end-to-end.
- **Cons:** relies on the client calling `complete` (a missed call leaves a `draft` — covered by resume/abort in TD-02 and the failure policy in TD-09).

### Option B: Storage bucket notification (webhook/event) enqueues the job
- Storage emits an event when the object is created and a listener enqueues the job.
- **Pros:** no client cooperation needed.
- **Cons:** depends on MinIO-specific notification setup (webhook target config), which varies by image/fork and by S3 provider; harder to authorize and to test; ordering with the DB state is looser.

**Recommendation:** Option A — a single, authorized, testable transition that does not depend on provider-specific event features of the (now fragmented) MinIO images.

**Decision:** A (accepted as recommended)

---

## TD-04: Object Storage Server and Client Library

**Scope:** Backend

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** Storage must be S3-compatible, and MinIO locally (already decided by the project plan). The official `minio/minio` Docker image can no longer be pulled, so the local image/server has to be chosen and pinned. The client library choice also affects the presigned-URL code.

**Options:**

### Option A: MinIO via the `pgsty/minio` image (+ `pgsty/mc` for bucket creation), `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`
- Community-maintained MinIO build that pulled successfully; the official AWS SDK v3 talks to it as generic S3 (`forcePathStyle`).
- **Pros:** keeps "MinIO locally" literally; AWS SDK is the reference S3 client and documents multipart and presigning; pull verified.
- **Cons:** third-party fork of an archived project: security fixes depend on its maintainer; the tag must be pinned (never `latest`).

### Option B: MinIO via the Chainguard image (`cgr.dev/chainguard/minio`)
- Hardened distribution of MinIO from a known supplier; same client as Option A.
- **Pros:** supplier with a security-update track record; pull verified.
- **Cons:** free-tier images may be limited to the latest tag (pinning/retention to confirm); different filesystem/user layout than typical MinIO docs; no `mc` companion image verified (bucket creation would need another way).

### Option C: Another S3-compatible server (e.g. Garage, SeaweedFS, RustFS)
- Actively developed S3-compatible stores usable in Compose.
- **Pros:** not dependent on the MinIO lineage.
- **Cons:** departs from "MinIO" in the plan; each has its own gaps in S3 API coverage (multipart/ListParts/Range/presign) that would need to be proven first.

**Recommendation:** Option A — it preserves the MinIO decision from the plan with a verified pull; the pinned tag and the exact multipart/`ListParts`/`Range` behaviour are confirmed by real integration tests in the storage SI. Option B is the fallback if the fork becomes unavailable.

**Decision:** A (accepted as recommended)
**Libraries:** `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`

---

## TD-05: Storage Endpoints — Internal vs. Public (Presigned URL Host)

**Scope:** Cross-layer

**Capability:** Transversal — covers: Serviço de armazenamento de arquivos (vídeos e thumbnails); Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance; Reprodução via streaming (sem necessidade de download completo); Download do vídeo pelo usuário

**Context:** A presigned URL embeds the host it was signed for. Services inside Compose reach the storage as `minio:9000` (required by the project's Docker-networking rule, never `localhost`), but a client outside Docker cannot resolve `minio`, and a signature made for `minio:9000` is invalid for `localhost:9000`. The same applies to tests, which run inside the container. The set of environment variables is a contract between the Joi schema, `compose.yaml` and `.env.example`.

**Options:**

### Option A: Two endpoints — internal for server-side calls, public for signing
- Env keys such as an internal endpoint (`minio:9000`, used by API/worker for `HeadObject`, `ListParts`, `Complete…`, and by ffprobe reads) and a public endpoint (what the client can reach, used only to create the presigned URLs). Two `S3Client` instances in the storage module.
- **Pros:** correct in dev, in tests and in production behind a real hostname; explicit contract; no host tricks.
- **Cons:** two sets of env keys to validate and keep consistent; both clients must share credentials and region.

### Option B: Single endpoint plus host aliasing
- One endpoint (`minio:9000`) and a hosts-file/DNS alias so that the host machine also resolves `minio`.
- **Pros:** one env key.
- **Cons:** requires a manual change to each developer's hosts file; does not generalize to production hostnames; fragile in CI.

### Option C: Do not expose presigned URLs; proxy all storage traffic through the API
- API reads/writes storage and relays bytes.
- **Pros:** one endpoint, storage never exposed.
- **Cons:** puts the 10GB upload and all streaming back on the API (contradicts TD-02 and TD-10); not recommended.

**Recommendation:** Option A — the only option that works inside the container (tests, worker) and for an external client without host hacks; the contract (keys, Joi rules, compose and `.env.example` entries) is defined in the plan.

**Decision:** A (accepted as recommended)

---

## TD-06: Worker Process Topology

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** Video processing (FFmpeg/ffprobe on up to 10GB files) is CPU and I/O heavy and must not affect API latency. The architecture diagram shows a separate "Video Worker" container.

**Options:**

### Option A: Same codebase, separate Compose service with a dedicated entrypoint
- A second entrypoint (e.g. `NestFactory.createApplicationContext` with a worker module that registers only the processor) run as its own `compose.yaml` service built from the same image/Dockerfile (with FFmpeg installed).
- **Pros:** reuses entities, config and storage module; process isolation from the API; matches the diagram; scales independently.
- **Cons:** the dev image must contain FFmpeg (also where tests run); two start commands to document (the project containers currently idle with `tail -f /dev/null`).

### Option B: Processor inside the API process
- Register the `@Processor` in the API module.
- **Pros:** no extra service or entrypoint.
- **Cons:** FFmpeg/CPU load shares the API process; contradicts the diagram and "sem impacto na performance".

### Option C: Separate project/package for the worker
- A new subproject with its own `package.json` and image.
- **Pros:** hard isolation, smaller worker image.
- **Cons:** duplicates entities/config or needs a shared package; monorepo tooling the project does not have; over-scoped for one job type.

**Recommendation:** Option A — process isolation as in the architecture diagram without duplicating domain code.

**Decision:** A (accepted as recommended)

---

## TD-07: Media Metadata Extraction and Thumbnail Generation

**Scope:** Backend

**Capability:** Transversal — covers: Processamento automático do vídeo após upload (extração de duração e metadados); Geração automática de thumbnail a partir de um frame do vídeo

**Context:** The worker must extract duration and metadata and produce a thumbnail from one frame of a file that may be 10GB and lives in object storage. FFmpeg/ffprobe must be installed in the image. `fluent-ffmpeg` is deprecated.

**Options:**

### Option A: Spawn `ffprobe`/`ffmpeg` directly (`child_process`) reading through a presigned GET URL
- ffprobe (`-print_format json -show_format -show_streams`) and ffmpeg (single-frame `-frames:v 1`) read the object over HTTP with range requests; the thumbnail is written to a temp file and uploaded.
- **Pros:** no dependency on a deprecated wrapper; never downloads 10GB to disk; metadata is plain JSON; a non-video file fails fast in ffprobe, feeding TD-09.
- **Cons:** the worker needs the process-spawning code and argument safety; for some containers (e.g. MP4 with `moov` at the end) ffprobe over HTTP makes extra range requests; the temp-file lifecycle must be handled.

### Option B: Download the object to local disk, then probe/extract
- Copy the file to the worker's disk, run ffprobe/ffmpeg locally, delete it.
- **Pros:** simplest and most robust for any container layout.
- **Cons:** needs up to 10GB of free scratch disk per concurrent job and a long copy before work starts.

### Option C: Node wrapper library (`fluent-ffmpeg`, `ffprobe-static`, etc.)
- Convenience API over the same binaries.
- **Pros:** less boilerplate.
- **Cons:** `fluent-ffmpeg` is deprecated; bundled static binaries add weight and version drift; still the same download-vs-URL question.

**Recommendation:** Option A — avoids the 10GB copy and the deprecated wrapper; fall back to Option B only for a file whose layout cannot be probed remotely. No transcoding is in the Phase 03 scope. Frame choice (e.g. a point inside the video, with a fallback for very short videos) is an implementation detail resolved in the plan.

**Decision:** A (accepted as recommended)

---

## TD-08: Unique Public Identifier (URL) per Video

**Scope:** Backend

**Capability:** URL única por vídeo, sem conflito com outros vídeos

**Context:** Each video needs a unique, non-conflicting URL. The identifier appears in public links, so it affects guessability and URL length. The internal primary key stays the table's own id.

**Options:**

### Option A: Short random identifier (`node:crypto`, base64url) with a unique constraint and bounded retry
- Generate e.g. 11 URL-safe characters from `crypto.randomBytes`, store in a unique-indexed column, retry on unique violation.
- **Pros:** short, URL-safe, non-enumerable; no extra dependency; conflicts are impossible at the database level.
- **Cons:** needs the retry-on-conflict code; a very small collision probability is handled by retry rather than by construction.

### Option B: UUID v4 as the public identifier
- Use the entity's UUID (as users/channels already do) in the URL.
- **Pros:** zero extra code; collision-free by practice; consistent with existing entities.
- **Cons:** long URLs (36 chars); no benefit of a separate public id.

### Option C: Library-generated short id (`nanoid`, or `sqids` over a sequence)
- A library creates short ids.
- **Pros:** well-known API.
- **Cons:** recent `nanoid` majors are ESM-only, which conflicts with the project's CommonJS/Jest setup (to be re-verified by `/plan-resolve` via context7); a new dependency for a few lines of code.

**Recommendation:** Option A — short, non-guessable URLs without a new dependency, with uniqueness guaranteed by the database constraint.

**Decision:** A (accepted as recommended)

---

## TD-09: Video Status Lifecycle and Failure Handling

**Scope:** Backend

**Capability:** Transversal — covers: Pré-cadastro automático do vídeo como rascunho ao iniciar o upload; Processamento automático do vídeo após upload (extração de duração e metadados)

**Context:** The video is pre-registered as a draft when the upload starts, goes through processing, and can fail (invalid file, FFmpeg error, storage or worker down). The status values, the transitions and the retry policy are a contract between the API, the worker and the database. Publication (public/unlisted, draft → published) belongs to Phase 04 and must not be pre-implemented here.

**Options:**

### Option A: Single `status` column: `draft → processing → ready` or `error`
- `draft` at `initiate`; `processing` when `complete` enqueues the job; `ready` when the worker stores metadata and thumbnail; `error` with a stored failure reason when attempts are exhausted. Job retries use `attempts` + exponential backoff; the processor is idempotent (re-running overwrites the same storage keys and fields); a stable job id per video prevents duplicates.
- **Pros:** one simple, queryable state machine; maps 1:1 to the plan's "rascunho" and to what Phase 04's panel will show.
- **Cons:** "draft" here means "upload not completed", so Phase 04 must add the publication concept (extra column/enum values) rather than reuse `draft` after `ready`.

### Option B: Two orthogonal fields: `processing_status` (`uploading|processing|ready|failed`) and a separate draft/publication flag
- Pipeline state is separate from the product state.
- **Pros:** no semantic overload; Phase 04 only changes the second field.
- **Cons:** introduces a publication field before Phase 04 needs it (partly anticipating that phase); more fields to keep consistent.

**Recommendation:** Option A — it matches the plan's wording with the smallest model and leaves publication to Phase 04; the lifecycle and retry numbers (e.g. 3 attempts, exponential backoff) are recorded in the plan. Enqueue and DB update are not atomic (Redis vs PostgreSQL), so the `complete` transition is ordered so that a failed enqueue leaves the video retryable.

**Decision:** A (accepted as recommended)

**Revisions:**
- 2026-12-15 — Retry policy fixed: 3 attempts with exponential backoff. Rationale: values were left as "e.g." in the recommendation; confirmed by the user in /plan-resolve (AMB-1).

---

## TD-10: Streaming and Download Delivery

**Scope:** Backend

**Capability:** Transversal — covers: Reprodução via streaming (sem necessidade de download completo); Download do vídeo pelo usuário

**Context:** Playback must work without downloading the whole file (HTTP Range / `206 Partial Content`), and the user must be able to download. The thumbnail is also served from storage. The diagram shows the frontend streaming from storage.

**Options:**

### Option A: API authorizes, then returns a presigned GET URL (302 redirect or URL in the response); storage serves Range/206
- Download uses a presigned URL with `response-content-disposition: attachment; filename=…`. The streaming endpoint is a short authorization + signing step, not a byte relay.
- **Pros:** no video bytes through the API; storage already implements Range/206; matches the diagram.
- **Cons:** URL expires (client must refresh); depends on the public endpoint (TD-05); with a 302 the player may re-hit the API on each seek, so the route needs the throttling treatment in TD-11.

### Option B: API proxies the bytes and implements Range itself
- API calls `GetObject` with the `Range` header and pipes the response with `206`/`Content-Range`.
- **Pros:** storage stays private and unexposed; one URL, no expiry.
- **Cons:** the API carries all playback traffic and must implement Range correctly; contradicts "sem impacto na performance".

### Option C: Public-read bucket with direct object URLs
- Objects readable without signing.
- **Pros:** simplest delivery.
- **Cons:** bypasses authorization entirely and exposes every object; incompatible with TD-12.

**Recommendation:** Option A — range support comes from the storage itself, the API stays out of the data path, and the authorization decision (TD-12) stays in the API. Streaming and download are verified with real `Range` requests expecting `206`.

**Decision:** A (accepted as recommended)

**Revisions:**
- 2026-12-15 — Stream and download routes return 200 with a JSON body {url, expiresAt} (no 302 redirect); presigned GET URL expiry 1 hour. Rationale: a redirect could be re-hit on every player seek and hit the throttler; confirmed by the user in /plan-resolve (AMB-3, AMB-1).

---

## TD-11: Rate-Limit Policy for Upload and Streaming Endpoints

**Scope:** Backend

**Capability:** Transversal — covers: Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance; Reprodução via streaming (sem necessidade de download completo)

**Context:** The global `ThrottlerGuard` allows 10 requests per 60 s per client (`auth.module.ts`). A 10GB upload split in 64 MiB parts needs many part URLs and status calls; a player may call the stream route repeatedly while seeking. The default limit would block both. Phase 02 TD-08 chose `@nestjs/throttler` globally and this TD only decides how the video routes relate to it.

**Options:**

### Option A: `@SkipThrottle()` on the part-signing, list-parts and stream/download routes; default limit elsewhere
- **Pros:** simple; those routes are authenticated and cheap (DB lookup + local signing).
- **Cons:** no abuse protection on those routes beyond authentication.

### Option B: Named throttler with a higher dedicated limit for video routes (`@Throttle`)
- **Pros:** still protected against abuse; limit is explicit and configurable.
- **Cons:** the number must be chosen and kept in the plan; more configuration.

### Option C: Keep the global limit and reduce calls (batch part signing, return a URL once)
- **Pros:** no change to throttling.
- **Cons:** player seek behaviour with a redirect cannot be fully controlled; risk of blocking legitimate playback.

**Recommendation:** Option B — video routes get an explicit, higher, configurable limit instead of being unprotected; the value is defined in the plan. Option A is acceptable if a simpler path is preferred.

**Decision:** B (accepted as recommended)
**Libraries:** `@nestjs/throttler`

**Revisions:**
- 2026-12-15 — Video routes limit fixed: 60 requests per 60 s per client (named throttler, configurable through env). Rationale: value was left to the plan; confirmed by the user in /plan-resolve (AMB-1).

---

## TD-12: Access Rule for Video Metadata, Stream and Download in Phase 03

**Scope:** Backend

**Capability:** Transversal — covers: Reprodução via streaming (sem necessidade de download completo); Download do vídeo pelo usuário; URL única por vídeo, sem conflito com outros vídeos

**Context:** Phase 03 creates the video and its unique URL, but public/unlisted visibility belongs to Phase 04 and anonymous viewing to Phase 05 (`docs/project-plan.md`). The access rule that applies while those phases do not exist must be defined without pre-implementing them. It feeds the Authorization Matrix.

**Options:**

### Option A: Owner-only in Phase 03
- Every video route (draft, processing, ready, stream, download, thumbnail) requires JWT and the owning channel's user.
- **Pros:** safe default; no visibility model needed; no anonymous path; Phases 04/05 widen access later.
- **Cons:** the unique URL is only usable by the owner until Phase 04/05; a `ready` video cannot be shared yet.

### Option B: `ready` videos readable without login by URL; other statuses owner-only
- **Pros:** shows the "URL única" end-to-end for any viewer.
- **Cons:** implements anonymous access (Phase 05 bullet) and a de facto "public" visibility before Phase 04 defines it; may need to be undone.

### Option C: Any authenticated user may read any `ready` video
- **Pros:** intermediate sharing without anonymous routes.
- **Cons:** still invents a visibility rule that Phase 04 does not define; no clear origin in the plan.

**Recommendation:** Option A — it satisfies the Phase 03 bullets (streaming and download by the user who uploaded) without anticipating Phases 04 and 05; widening access is a deliberate change in those phases.

**Decision:** A (accepted as recommended)

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|----------------|--------|
| TD-01 | Backend | Background queue technology | A — BullMQ + Redis | A |
| TD-02 | Cross-layer | Large-file upload protocol and resumability | A — S3 multipart, presigned part URLs, direct to storage | A |
| TD-03 | Backend | Processing trigger after upload | A — explicit `complete` endpoint enqueues the job | A |
| TD-04 | Backend | Object storage server and client library | A — `pgsty/minio` (pinned) + AWS SDK v3 | A |
| TD-05 | Cross-layer | Storage endpoints: internal vs. public | A — two endpoints | A |
| TD-06 | Backend | Worker process topology | A — same code, separate Compose service/entrypoint | A |
| TD-07 | Backend | Metadata extraction and thumbnail generation | A — spawn ffprobe/ffmpeg over presigned URL | A |
| TD-08 | Backend | Unique public identifier (URL) | A — short `node:crypto` id + unique constraint | A |
| TD-09 | Backend | Status lifecycle and failure handling | A — `draft → processing → ready/error`, retry with backoff | A |
| TD-10 | Backend | Streaming and download delivery | A — presigned GET, storage serves Range/206 | A |
| TD-11 | Backend | Rate-limit policy for video routes | B — named, higher, configurable limit | B |
| TD-12 | Backend | Access rule in Phase 03 | A — owner-only | A |
