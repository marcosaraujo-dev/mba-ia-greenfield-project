---
kind: phase
name: phase-03-videos
test_specs_aware: true
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-15T15:00:51-03:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-15T15:00:26-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-15T14:59:57-03:00"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

Deliver the backend video pipeline — direct-to-storage resumable upload of files up to 10 GiB with an automatic draft pre-registration, background processing (duration/metadata extraction and thumbnail generation) by a separate worker over a real queue, a unique URL per video, and streaming/download delivery — running entirely on Docker Compose infrastructure (PostgreSQL, Redis, MinIO, worker).

---

## Step Implementations

<!-- SIs will be written in Phase B -->

---

## Technical Specifications

### Data Model

#### Video

Table `videos` (entity `src/videos/entities/video.entity.ts`, migration created in SI-03.2). One row per uploaded video; the row is created as a `draft` the moment the upload is initiated *(per phase-03-videos/TD-09)*.

| Field | Type | Constraints |
|-------|------|-------------|
| id | uuid | PK, generated (`uuid_generate_v4()`, same as the existing tables) |
| public_id | varchar(16) | unique, not null — short non-guessable identifier used in every public route *(per phase-03-videos/TD-08)* |
| channel_id | uuid | not null, FK → `channels(id)` |
| title | varchar(255) | not null — initial value is the original file name without extension (editing the title belongs to Phase 04) |
| original_filename | varchar(255) | not null — used as the download file name |
| content_type | varchar(100) | not null — declared MIME type, must start with `video/` |
| size_bytes | bigint | not null — declared size; TypeORM returns `bigint` as `string`, so the column carries a `ValueTransformer` (string ↔ number, safe up to 2^53 > 10 GiB) |
| status | enum `video_status` | not null, default `draft`; values `draft`, `processing`, `ready`, `error` *(per phase-03-videos/TD-09)* |
| error_reason | text | nullable — set only when `status = error` |
| upload_id | varchar(255) | nullable — S3 multipart `UploadId`; set at initiate, cleared when the upload is completed or aborted |
| storage_key | varchar(255) | not null — object key of the original file, `videos/{id}/original` |
| thumbnail_key | varchar(255) | nullable — object key of the thumbnail, `videos/{id}/thumbnail.jpg`, set by the worker |
| duration_seconds | double precision | nullable — set by the worker |
| width | integer | nullable — set by the worker |
| height | integer | nullable — set by the worker |
| video_codec | varchar(50) | nullable — set by the worker |
| audio_codec | varchar(50) | nullable — set by the worker (null when the file has no audio stream) |
| bit_rate | bigint | nullable — set by the worker; same string ↔ number `ValueTransformer` as `size_bytes` |
| created_at | timestamp | not null, default `now()` (`@CreateDateColumn`, same convention as `channels`) |
| updated_at | timestamp | not null, default `now()` (`@UpdateDateColumn`) |

**Relations:** `Channel` has many `Video` (many-to-one from `Video.channel` via `channel_id`; no `ON DELETE` cascade — default `NO ACTION`, same as the Phase 02 foreign keys).
**Indexes:** unique on `public_id`; non-unique on `channel_id` (foreign key lookup).
**Status transitions** *(per phase-03-videos/TD-09)*: `draft → processing` (upload completed and job enqueued), `processing → ready` (worker success), `processing → error` (worker failed after its last attempt, or size mismatch detected at completion). A video in `ready` or `error` never returns to `draft`.
**Public identifier** *(per phase-03-videos/TD-08)*: 8 random bytes from `node:crypto` encoded as base64url (11 characters). Uniqueness is enforced by the database constraint; generation retries up to 5 times when Postgres reports a unique violation on `public_id` (same bounded-retry shape as `ChannelsService.createChannel`).
**Object keys:** all objects live in the single bucket configured by `STORAGE_BUCKET`; keys are derived from the internal `id`, never from user input.

### API Contracts

All routes below are served by `VideosController` (`@Controller('videos')`, no `/api` prefix — same as `AuthController`), require `Authorization: Bearer <access token>` (the global `JwtAuthGuard` applies; none is `@Public()`, per phase-03-videos/TD-12), are subject to the named throttler `videos` (60 requests per 60 s per client by default, configurable by env — per phase-03-videos/TD-11), and return errors in the inherited `{ statusCode, error, message }` shape (per phase-02-auth/TD-07). `:publicId` is the video's `public_id`; the route `GET /videos/:publicId` is the unique URL of the video *(per phase-03-videos/TD-08)*.

**Upload flow (client side):** `POST /videos` → for each part `PUT` the raw bytes to a presigned URL obtained from `POST /videos/:publicId/upload/part-urls` (direct to storage, never through the API — per phase-03-videos/TD-02) → `POST /videos/:publicId/upload/complete`. To resume after an interruption the client calls `GET /videos/:publicId/upload` and sends only the parts that are missing.

#### POST /videos (SI-03.4)

Initiates an upload: creates the video as a `draft` (automatic pre-registration), opens the S3 multipart upload and returns the upload plan.

**Request headers:**
- Authorization: Bearer <access token>
- Content-Type: application/json

**Request body:**
- filename: string, required — 1 to 255 characters
- contentType: string, required — must start with `video/`, at most 100 characters
- sizeBytes: integer, required — at least 1; the maximum is `VIDEO_MAX_SIZE_BYTES` (default 10,737,418,240 = 10 GiB), enforced in the service

**Response 201:**
- publicId: string — the unique identifier / URL segment of the video
- status: string — always `draft`
- partSize: number — bytes per part (`VIDEO_PART_SIZE_BYTES`, default 67,108,864 = 64 MiB)
- totalParts: number — `ceil(sizeBytes / partSize)`; every part has `partSize` bytes except the last

**Error responses:**
- 400 VALIDATION_ERROR: when the body fails validation (missing field, `contentType` not starting with `video/`, `sizeBytes` below 1, unknown property)
- 401: when the access token is missing or invalid (guard default)
- 404 CHANNEL_NOT_FOUND: when the authenticated user has no channel
- 413 VIDEO_FILE_TOO_LARGE: when `sizeBytes` is greater than `VIDEO_MAX_SIZE_BYTES`
- 429: when the `videos` throttler limit is exceeded

---

#### GET /videos/:publicId/upload (SI-03.4)

Returns the state of an in-progress upload so the client can resume (parts come from the storage's own part ledger via `ListParts` — per phase-03-videos/TD-02).

**Request headers:**
- Authorization: Bearer <access token>

**Response 200:**
- publicId: string
- status: string — `draft`
- partSize: number
- totalParts: number
- uploadedParts: array of `{ partNumber: number, size: number }` — parts already stored, ascending by `partNumber`

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_UPLOAD_NOT_ACTIVE: when the video is not in `draft`
- 429: when the `videos` throttler limit is exceeded

---

#### POST /videos/:publicId/upload/part-urls (SI-03.4)

Signs presigned `PUT` URLs for the requested parts. The URLs are signed with the **public** storage endpoint so they work from outside the Docker network *(per phase-03-videos/TD-05)* and expire after `VIDEO_URL_EXPIRATION_SECONDS` (default 3600 — per phase-03-videos/TD-02).

**Request headers:**
- Authorization: Bearer <access token>
- Content-Type: application/json

**Request body:**
- partNumbers: array of integers, required — at least 1 element, each at least 1, no duplicates; each must be at most `totalParts` (checked in the service)

**Response 200:**
- urls: array of `{ partNumber: number, url: string }`
- expiresAt: string — ISO 8601 instant at which the URLs stop working

**Error responses:**
- 400 VALIDATION_ERROR: when `partNumbers` is missing, empty, contains a non-integer, a value below 1 or duplicates
- 400 VIDEO_INVALID_PART_NUMBER: when a part number is greater than `totalParts`
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_UPLOAD_NOT_ACTIVE: when the video is not in `draft`
- 429: when the `videos` throttler limit is exceeded

---

#### POST /videos/:publicId/upload/complete (SI-03.5)

Finishes the upload and triggers processing *(explicit trigger — per phase-03-videos/TD-03)*. The server lists the stored parts itself, so the client does not send ETags. The operation is idempotent with respect to the storage: if the multipart upload was already completed by a previous attempt whose enqueue failed, the existing object is verified and the video is enqueued again.

**Request headers:**
- Authorization: Bearer <access token>

**Response 202:**
- publicId: string
- status: string — `processing`

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_UPLOAD_NOT_ACTIVE: when the video is not in `draft`
- 409 VIDEO_UPLOAD_INCOMPLETE: when the stored parts do not cover `totalParts` or their sizes do not add up to `size_bytes`
- 422 VIDEO_SIZE_MISMATCH: when the object size reported by `HeadObject` after completion differs from `size_bytes` (the video is also moved to `error`)
- 429: when the `videos` throttler limit is exceeded
- 503 VIDEO_ENQUEUE_FAILED: when the job cannot be published to the queue (the video stays in `draft` and the call can be repeated)

---

#### DELETE /videos/:publicId/upload (SI-03.4)

Aborts an upload: aborts the S3 multipart upload (discarding stored parts) and deletes the draft row. This is the only cleanup path in Phase 03 — automatic expiry of abandoned uploads is a known limitation (see `## Non-UI / Deferred Capabilities` in `context.md`).

**Request headers:**
- Authorization: Bearer <access token>

**Response 204:** No content.

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_UPLOAD_NOT_ACTIVE: when the video is not in `draft`
- 429: when the `videos` throttler limit is exceeded

---

#### GET /videos/:publicId (SI-03.7)

Returns the video's metadata and processing status (the client polls this route while `status` is `processing`).

**Request headers:**
- Authorization: Bearer <access token>

**Response 200:**
- publicId: string
- title: string
- originalFilename: string
- contentType: string
- sizeBytes: number
- status: string — `draft`, `processing`, `ready` or `error`
- errorReason: string or null — only when `status` is `error`
- durationSeconds: number or null
- width: number or null
- height: number or null
- videoCodec: string or null
- audioCodec: string or null
- bitRate: number or null
- thumbnail: `{ url: string, expiresAt: string }` or null — presigned GET URL (public endpoint, expiry `VIDEO_URL_EXPIRATION_SECONDS`); null until the worker generates the thumbnail
- createdAt: string — ISO 8601
- updatedAt: string — ISO 8601

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 429: when the `videos` throttler limit is exceeded

---

#### GET /videos/:publicId/stream (SI-03.7)

Returns a presigned GET URL for playback. The API stays out of the data path: the storage serves the bytes and honours `Range` requests with `206 Partial Content`, so a player can start and seek without downloading the whole file *(per phase-03-videos/TD-10)*. The route answers `200` with JSON instead of a redirect so a player's seeks do not hit the throttler again *(TD-10 revision)*.

**Request headers:**
- Authorization: Bearer <access token>

**Response 200:**
- url: string — presigned GET URL signed with the public storage endpoint
- expiresAt: string — ISO 8601 instant; the URL expires after `VIDEO_URL_EXPIRATION_SECONDS` (default 3600)

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_NOT_READY: when `status` is not `ready`
- 429: when the `videos` throttler limit is exceeded

---

#### GET /videos/:publicId/download (SI-03.7)

Same shape and rules as `GET /videos/:publicId/stream`, but the signed URL carries `ResponseContentDisposition: attachment; filename=<original_filename>` so the browser saves the file under its original name.

**Request headers:**
- Authorization: Bearer <access token>

**Response 200:**
- url: string — presigned GET URL whose response carries `Content-Disposition: attachment`
- expiresAt: string — ISO 8601 instant

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_NOT_READY: when `status` is not `ready`
- 429: when the `videos` throttler limit is exceeded

---

#### Validation Rules — Video endpoints

- `filename`: required string, 1 to 255 characters
- `contentType`: required string, at most 100 characters, must match `^video/`
- `sizeBytes`: required integer, at least 1 (upper bound `VIDEO_MAX_SIZE_BYTES` is a business rule raised as `VIDEO_FILE_TOO_LARGE`)
- `partNumbers`: required array, at least 1 element, integers at least 1, unique (upper bound `totalParts` is a business rule raised as `VIDEO_INVALID_PART_NUMBER`)
- The global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) applies; unknown properties are rejected *(inherited from phase-02-auth/TD-06)*

### Authorization Matrix

Access rule of Phase 03 *(per phase-03-videos/TD-12)*: every video route is restricted to the owner — the user whose channel (`channels.user_id`) owns the video. There is no public or anonymous access; widening it belongs to Phases 04 and 05. "Authenticated" means a logged-in user who does not own the video: the API answers `404 VIDEO_NOT_FOUND` (not `403`) so the existence of other users' videos is not disclosed (plan-level choice within TD-12).

| Endpoint | Anonymous | Authenticated | Owner |
|----------|-----------|---------------|-------|
| POST /videos | ✗ (401) | ✓ (creates under their own channel) | ✓ |
| GET /videos/:publicId/upload | ✗ (401) | ✗ (404) | ✓ |
| POST /videos/:publicId/upload/part-urls | ✗ (401) | ✗ (404) | ✓ |
| POST /videos/:publicId/upload/complete | ✗ (401) | ✗ (404) | ✓ |
| DELETE /videos/:publicId/upload | ✗ (401) | ✗ (404) | ✓ |
| GET /videos/:publicId | ✗ (401) | ✗ (404) | ✓ |
| GET /videos/:publicId/stream | ✗ (401) | ✗ (404) | ✓ |
| GET /videos/:publicId/download | ✗ (401) | ✗ (404) | ✓ |

Ownership is checked in `VideosService` (video → channel → `user_id` equals the JWT `sub`), not in a guard, so the rule is unit-testable with a mocked repository and integration-testable against the real database.

### Error Catalog

Response shape `{ statusCode, error, message }` is inherited from phase-02-auth/TD-07 (`DomainException` + `DomainExceptionFilter`); each code below is a new `DomainException` subclass in `src/common/exceptions/domain.exception.ts`.

| errorCode | HTTP | Trigger |
|-----------|------|---------|
| VIDEO_NOT_FOUND | 404 | The video does not exist or is not owned by the caller |
| CHANNEL_NOT_FOUND | 404 | The authenticated user has no channel when initiating an upload |
| VIDEO_FILE_TOO_LARGE | 413 | `sizeBytes` is greater than `VIDEO_MAX_SIZE_BYTES` |
| VIDEO_INVALID_PART_NUMBER | 400 | A requested part number is greater than `totalParts` |
| VIDEO_UPLOAD_NOT_ACTIVE | 409 | Upload route called for a video that is not in `draft` |
| VIDEO_UPLOAD_INCOMPLETE | 409 | At completion the stored parts do not cover `totalParts` or their total size differs from `size_bytes` |
| VIDEO_SIZE_MISMATCH | 422 | `HeadObject` after completion reports a size different from `size_bytes` (the video moves to `error`) |
| VIDEO_NOT_READY | 409 | Stream or download requested while `status` is not `ready` |
| VIDEO_ENQUEUE_FAILED | 503 | The processing job could not be published after the upload was completed in storage |
| VALIDATION_ERROR | 400 | Request body fails class-validator (existing `ValidationExceptionFilter`) |
| _(no errorCode)_ | 429 | `videos` throttler limit exceeded (framework `ThrottlerException`, not a `DomainException`) |

**Worker failure reasons** (stored in `videos.error_reason`, never returned as an HTTP error; `status` becomes `error` *(per phase-03-videos/TD-09)*):

| error_reason | Trigger |
|--------------|---------|
| MEDIA_PROBE_FAILED | `ffprobe` exits with a non-zero code or its output cannot be parsed (e.g. the file is not a media file) |
| NO_VIDEO_STREAM | `ffprobe` succeeds but the file has no video stream |
| THUMBNAIL_FAILED | `ffmpeg` could not extract a frame or the thumbnail upload to storage failed |
| SIZE_MISMATCH | Size verification failed at completion (set by the API, see `VIDEO_SIZE_MISMATCH`) |

### Events/Messages

#### video-processing / process-video

Queue `video-processing` (BullMQ over Redis — per phase-03-videos/TD-01); job name `process-video`.

**Payload:**

```json
{ "videoId": "uuid" }
```

**Producer:** `VideosService.completeUpload` (per `phase-03-videos/TD-03`), publishing with the stable `jobId` `process-video:{videoId}` so a repeated `complete` never creates a second job (per `phase-03-videos/TD-09`)
**Consumer:** `VideoProcessor` running in the separate `worker` Compose service (per `phase-03-videos/TD-06`)
**Trigger:** the video moves `draft → processing` after the storage confirms the completed upload
**Delivery semantics:** at-least-once with the job options `attempts: 3` and `backoff: { type: 'exponential', delay: 5000 }` (attempts and exponential backoff per `phase-03-videos/TD-09` revision; the 5000 ms base delay is a plan-level constant). The processor is idempotent: it only works on videos in `processing`, and it overwrites the metadata and thumbnail key deterministically, so a retry or duplicate delivery produces the same final state. When the last attempt fails, the worker sets `status = error` and `error_reason`.

---

<!-- phase-a-complete -->

## Dependency Map

<!-- Dep Map will be written in Phase B -->

---

## Deliverables

<!-- Deliverables will be written in Phase B -->
