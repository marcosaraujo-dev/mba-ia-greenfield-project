---
scope_type: phase
related_phases: [4]
status: decided
date: 2026-12-19
scope_description: "Backend for video management and channel: categories, video editing (title, description, category, custom thumbnail), public/unlisted visibility, draft → publish flow, channel management panel, channel editing and the public channel page."
---

# Technical Decisions — Phase 04: Gerenciamento de Vídeos e Canal

_Subprojects in scope:_

- `nestjs-project/` — backend that delivers the categories, video-edit/publish, channel-panel, channel-edit and public-channel-page routes, plus the schema changes (migrations) they need.
- `next-frontend/` — out of scope for this phase (backend-only, decided by the user for this challenge, same as Phase 03). No TD in this document; the panel and channel screens belong to a later frontend effort.

**Inherited decisions (not reopened):** `@nestjs/config` + Joi + `registerAs` (phase-01); custom `DomainException` + exception filters, `class-validator` DTOs, global `@nestjs/throttler`, custom `JwtAuthGuard` with `@Public()` opt-out (phase-02 TD-02/06/07/08); nickname allowlist `[a-z0-9_]` (phase-02 TD-10); BullMQ worker, S3-compatible storage with two endpoints (internal/public presign), `public_id` short random identifier, single `status` column `draft → processing → ready | error`, presigned GET delivery with 1 h expiry, named throttler `videos`, owner-only access to video metadata/stream/download (phase-03 TD-01..TD-12).

**Facts gathered during research (traceable sources):**

- Phase 03 `TD-09` left publication explicitly to this phase: "`draft` here means upload not completed, so Phase 04 must add the publication concept". Source: `docs/decisions/technical-decisions-phase-03-videos.md`.
- Current `videos` table (`nestjs-project/src/videos/entities/video.entity.ts`) has `status` enum (`draft|processing|ready|error`), `thumbnail_key`, `title`, `channel_id`, `created_at`, `updated_at`; it has **no** description, category, visibility, publication date or counters. `channels` has `name` (50), `nickname` (50, unique), `description` (text, nullable).
- Views, likes and comments do not exist yet: views belong to Fase 05, likes/comments to Fase 06 (`docs/project-plan.md`), but the Fase 04 panel bullet already lists them as columns.
- The worker writes `thumbnail_key` when it generates the frame thumbnail (Phase 03); a re-run overwrites it. A custom thumbnail must not be lost by such a re-run.
- `docs/project-plan.md` makes anonymous viewing a Fase 05 capability; the public channel page (this phase) is the only anonymous surface planned here.

---

## TD-01: Publication Model — Visibility and Draft → Publish Flow

**Scope:** Backend

**Capability:** Transversal — covers: Visibilidade do vídeo: público (aparece para todos) ou unlisted (somente via link); Fluxo de rascunho → publicação

**Context:** Phase 03 only has the pipeline `status` (`draft` = upload not completed). Phase 04 needs "público vs unlisted", a "rascunho → publicação" flow, and the panel must show a single human status. The publication concept must be added without breaking the pipeline contract between API, worker and DB.

**Options:**

### Option A: Keep `status` as pipeline state; add `visibility` enum (`public`, `unlisted`) and nullable `published_at`
- A video is *published* when `published_at IS NOT NULL`; publish requires `status = ready`, a non-empty title and a category. `visibility` is chosen at publish time (editable afterwards). Unpublish sets `published_at` back to `NULL`. The panel shows a derived label (draft/processing/published/error).
- **Pros:** orthogonal fields; the worker and TD-09 stay untouched; `published_at` doubles as the "tempo de publicação" column and the ordering key of the public listing.
- **Cons:** two fields to keep consistent (publish only from `ready`; reprocessing must not silently unpublish); derived label logic lives in the API.

### Option B: Extend the `status` enum with `published` (`draft → processing → ready → published`), plus a `visibility` column
- Unpublish returns to `ready`.
- **Pros:** one column drives the panel status.
- **Cons:** the worker/enum contract of Phase 03 changes; `status` mixes pipeline and product state; reprocessing semantics become ambiguous (`published` → `processing`?).

### Option C: Single `visibility` enum (`draft`, `unlisted`, `public`) orthogonal to `status`
- `draft` = not published, `unlisted`/`public` = published with that visibility; publish requires `status = ready`.
- **Pros:** one field expresses both publication and visibility; no separate date needed for the flag.
- **Cons:** the publication timestamp needs its own column anyway; two meanings of "draft" (upload draft vs publication draft) coexist.

**Recommendation:** Option A — it keeps the Phase 03 pipeline contract intact (as TD-09 anticipated), gives the panel a timestamp for free and makes illegal states checkable (`published_at` only when `ready`). The word "draft" in the API is defined as `published_at IS NULL`.

**Decision:** A (accepted as recommended)

**Revisions:**
- 2026-12-21 — The two references to "TD-09" in this TD (Option A Pros, Recommendation) mean `phase-03-videos/TD-09` (worker lifecycle/retry), not the local TD-09 of this document. Option A unchanged. Rationale: Clarification of a reference made ambiguous when the local TD-09 was added (plan-validate AMB-3).

---

## TD-02: Video Categories — Source and Storage

**Scope:** Backend

**Capability:** Categorias de vídeo disponíveis na plataforma

**Context:** The platform offers a set of categories; the video editor selects one, and Fase 05 will suggest videos of the same category. The list must be the same for all clients and queryable by API.

**Options:**

### Option A: `categories` table (id, slug, name) seeded by the project's seed mechanism, FK `category_id` (nullable) on `videos`, read-only public `GET /categories`
- Adding a category is a seed/migration change, not an API write.
- **Pros:** referential integrity; list returned by API; easy joins for Fase 05 suggestions; names are data, not code.
- **Cons:** a table and a seed to maintain; no admin CRUD (none is required by the plan).

### Option B: Fixed list in code (TypeScript constant / Postgres enum)
- **Pros:** no join, no seed.
- **Cons:** adding a category needs a deploy (and an enum migration); names/labels embedded in code and DB type.

### Option C: Free-form tags per video
- **Pros:** flexible.
- **Cons:** not "categorias disponíveis na plataforma"; breaks same-category suggestions (typos, duplicates).

**Recommendation:** Option A — a seeded table keeps integrity and makes Fase 05 suggestions a simple FK match; an admin CRUD is out of scope because the plan only asks for categories "disponíveis". The category is optional on drafts and required to publish (TD-01).

**Decision:** A (accepted as recommended)

---

## TD-03: Custom Thumbnail Upload

**Scope:** Backend

**Capability:** Edição das informações do vídeo: título, descrição, categoria e thumbnail customizada

**Context:** The owner can replace the generated thumbnail with an image. It must be stored in object storage, must not be overwritten by a worker re-run, and the type of the uploaded bytes must be trustworthy because it is later served to other users.

**Options:**

### Option A: Multipart upload through the API (`multipart/form-data`, small size cap), content validated server-side, then stored in the bucket
- Cap around 2 MiB; accepted types JPEG/PNG/WebP validated by magic bytes (not only by `Content-Type`); stored under `videos/{id}/thumbnail-custom.{ext}` and recorded in a new `custom_thumbnail_key` column (generated `thumbnail_key` stays as fallback).
- **Pros:** one client call; the API sees the bytes, so content can be validated before it is stored; no dependency on bucket CORS/ETag for images.
- **Cons:** image bytes pass through the API (bounded by the cap); needs an upload interceptor and a magic-byte check.

### Option B: Presigned PUT directly to storage (like the video upload), then a confirm call
- **Pros:** reuses Phase 03 storage pattern; no bytes through the API.
- **Cons:** the API cannot validate content before the object exists (only HEAD size/type); two round-trips for a tiny file; CORS/ETag setup for the browser.

### Option C: Accept a URL / base64 in JSON
- **Pros:** no multipart parsing.
- **Cons:** base64 inflates the payload; URL fetch opens SSRF; not a normal upload contract.

**Recommendation:** Option A — images are small, so passing them through the API is cheap and is the only option that validates content before it is stored; a separate `custom_thumbnail_key` protects it from the worker's overwrite. Library choice for the interceptor/magic bytes is confirmed in `/plan-resolve` via context7.

**Decision:** A (accepted as recommended)
**Libraries:** `@types/multer`

**Revisions:**
- 2026-12-21 — Library and limits fixed: Nest built-ins only (`FileInterceptor` over multer 2.1.1 from `@nestjs/platform-express`, `ParseFilePipe` with `MaxFileSizeValidator` and `FileTypeValidator`, which detects the type from the file's magic number); the only new package is `@types/multer` (devDependency). Limits: JPEG, PNG and WebP; maximum 2 MiB (2,097,152 bytes). Rationale: values left open in the recommendation; confirmed by the user in /plan-resolve (AMB-2).
- 2026-12-22 — Type validation changed during SI-04.9: `FileTypeValidator` is replaced by an in-house `ThumbnailFileValidator` backed by `detectImageType` (magic-number check for JPEG, PNG and WebP, `src/videos/image-type.util.ts`). Rationale: the installed Nest (11.1.16) has no `overrideMimeType` option, and the built-in validator loads `file-type` (ESM-only), which fails under Jest (CJS) and answered 422 for a valid PNG. The service also derives the stored `Content-Type` and extension from the detected bytes, never from the client. Size cap (2 MiB) and `MaxFileSizeValidator` are unchanged; `THUMBNAIL_FILE_TYPE` was removed from `videos.constants`. Library list is unchanged (`@types/multer` only).

---

## TD-04: Thumbnail Delivery in Listings (Panel and Public Channel Page)

**Scope:** Backend

**Capability:** Transversal — covers: Painel de gerenciamento de vídeos do canal (thumbnail, título, visualizações, likes, comentários, tempo de publicação e status); Página pública do canal com informações e listagem de vídeos

**Context:** Both listings return a thumbnail per video, and the public page is anonymous. Storage objects are private (phase-03 TD-10), so a URL must be produced for each item without exposing the bucket.

**Options:**

### Option A: Include a presigned GET URL per item in the list response (local signing, 1 h expiry)
- Signing is computed locally with the public client (no network call per item).
- **Pros:** consistent with TD-10 of Phase 03; no byte relay; bucket stays private; trivial to implement.
- **Cons:** URLs change on every response (poor browser/CDN caching); expire after 1 h.

### Option B: Dedicated route `GET /videos/{publicId}/thumbnail` returning a short-lived redirect or URL
- **Pros:** stable URL in the list; authorization can be re-evaluated per request (e.g., hide after unpublish).
- **Cons:** one extra request per thumbnail; goes through the throttler; Phase 03 deliberately avoided redirects for the player.

### Option C: Public-read bucket prefix for thumbnails only
- **Pros:** stable, cacheable, CDN-friendly URLs.
- **Cons:** thumbnails of drafts/unlisted videos become reachable by anyone who knows the key; a second storage-access model next to presigned URLs.

**Recommendation:** Option A — it follows the delivery model already decided in Phase 03, needs no new route, and keeps all objects private; stable/cacheable thumbnail URLs can be revisited when a CDN enters the architecture.

**Decision:** A (accepted as recommended)

---

## TD-05: Engagement Counters in the Panel (Views, Likes, Comments)

**Scope:** Backend

**Capability:** Painel de gerenciamento de vídeos do canal (thumbnail, título, visualizações, likes, comentários, tempo de publicação e status)

**Context:** The panel must show views, likes and comments, but those features arrive in Fase 05 (views) and Fase 06 (likes, comments). The response contract of the panel must exist now without pre-implementing those phases.

**Options:**

### Option A: Denormalized counter columns on `videos` (`view_count`, `like_count`, `comment_count`, default 0), returned by the panel
- Later phases own the increment/decrement logic.
- **Pros:** the panel contract is final now; reading is a plain column (no aggregates per row); fits sorting by views/likes later.
- **Cons:** columns exist before their producers; later phases must keep them consistent (increments, possibly reconciliation).

### Option B: Panel returns constant `0` fields; later phases compute counts by aggregation (`COUNT` over their own tables)
- **Pros:** no schema change now; no denormalization.
- **Cons:** the contract is a placeholder; aggregates per listing row become costly as data grows; each later phase must change the panel query.

### Option C: Omit the three fields until Fase 05/06
- **Pros:** no placeholders.
- **Cons:** the phase bullet explicitly lists these columns; the panel contract would change later.

**Recommendation:** Option A — it fixes the panel contract now at the cost of three integer columns, and avoids per-row aggregates in a listing that will also be sorted by those values. Phases 05/06 only have to maintain the counters.

**Decision:** A (accepted as recommended)

---

## TD-06: Listing Contract — Pagination, Filters and Ordering

**Scope:** Backend

**Capability:** Transversal — covers: Painel de gerenciamento de vídeos do canal (thumbnail, título, visualizações, likes, comentários, tempo de publicação e status); Página pública do canal com informações e listagem de vídeos

**Context:** The channel panel (owner-only, all statuses) and the public channel page (anonymous, published `public` videos only) list videos that can grow without bound. The response shape and paging style are a contract with whatever frontend consumes them (OpenAPI).

**Options:**

### Option A: Offset pagination (`page`, `pageSize` with a hard maximum) returning `{ items, total, page, pageSize }`; panel supports filter by status and ordering by `created_at`/`published_at`; public page orders by `published_at DESC, id`
- **Pros:** simple; supports "page N of M" panels and total counts; fits the panel's table UI; fixed tie-breaker keeps pages stable.
- **Cons:** deep pages cost more; rows inserted between requests can shift items.

### Option B: Cursor (keyset) pagination over (`published_at`, `id`)
- **Pros:** stable and efficient at depth; no total scan.
- **Cons:** no direct jump to page N or total count without an extra query; more complex client contract for a table panel.

### Option C: No pagination (return all)
- **Pros:** trivial.
- **Cons:** unbounded response; violates the performance goal.

**Recommendation:** Option A — the panel is a table that needs totals and filters, channel sizes in this project stay small, and offset keeps one uniform contract for both listings; keyset can replace it later behind the same endpoint if channels get large.

**Decision:** A (accepted as recommended)

---

## TD-07: Channel Edit — Nickname, Name and Description Rules

**Scope:** Backend

**Capability:** Edição das informações do canal: nickname, nome e descrição

**Context:** The `nickname` is unique and is the public identifier of the channel page, so changing it breaks existing links. Phase 02 generated nicknames from the e-mail prefix with an `[a-z0-9_]` allowlist and a 50-char limit. The edit route must define the rules for a user-chosen nickname.

**Options:**

### Option A: Free change by the owner with format validation (same allowlist, length 3–50), uniqueness checked case-insensitively with `409` on conflict; `name` 1–50, `description` up to a fixed limit
- The old nickname is released immediately; no redirect.
- **Pros:** matches the plan bullet literally; reuses Phase 02 rules; no extra state.
- **Cons:** old links break; a released nickname can be taken by someone else (impersonation risk).

### Option B: Option A plus a cool-down (e.g., one nickname change per N days) and reservation of the old nickname
- **Pros:** limits abuse and link breakage.
- **Cons:** extra column/table and policy numbers not asked by the plan.

### Option C: Nickname immutable after creation; only name and description editable
- **Pros:** stable URLs.
- **Cons:** contradicts the bullet that lists nickname among editable fields.

**Recommendation:** Option A — it implements the bullet with the smallest model; the uniqueness check relies on the existing DB constraint (race-safe) mapped to a domain `409`. Cool-down/reservation can be added later as a revision if abuse appears.

**Decision:** A (accepted as recommended)

---

## TD-08: Anonymous Access Boundary in Phase 04

**Scope:** Backend

**Capability:** Transversal — covers: Visibilidade do vídeo: público (aparece para todos) ou unlisted (somente via link); Página pública do canal com informações e listagem de vídeos

**Context:** Phase 03 TD-12 made every video route owner-only. Phase 04 introduces visibility and a public channel page, but anonymous viewing (watching, streaming, downloading by anyone) is a Fase 05 capability. The boundary must be set so Phase 04 neither stays closed nor pre-implements Fase 05.

**Options:**

### Option A: Anonymous in Phase 04 = category list + public channel page + its video list (only `published`, `ready`, `public` videos). Video detail, stream and download stay owner-only until Fase 05
- Unlisted videos never appear in any listing; their direct-link access is delivered in Fase 05.
- **Pros:** satisfies every Phase 04 bullet; does not anticipate Fase 05 ("Acesso anônimo", unlisted via link); keeps TD-12 of Phase 03 valid for the data path.
- **Cons:** "unlisted" is only observable in the panel until Fase 05 enables link access.

### Option B: Also open video metadata by `public_id` for published `public`/`unlisted` videos (no stream/download)
- **Pros:** unlisted becomes testable end-to-end now.
- **Cons:** implements part of a Fase 05 bullet; widens the Authorization Matrix beyond the phase scope.

### Option C: Open metadata, stream and download for published videos
- **Pros:** complete anonymous viewing early.
- **Cons:** pulls Fase 05 forward; revisits TD-10/TD-12 of Phase 03.

**Recommendation:** Option A — it stays inside the Phase 04 bullets and leaves a clean seam for Fase 05, which will widen access deliberately (as TD-12 of Phase 03 already anticipated).

**Decision:** A (accepted as recommended)

---

## TD-09: Video Editing From the Panel — Edit Contract and Publication Actions

**Scope:** Backend

**Capability:** Edição de vídeos a partir do painel

**Context:** The panel (TD-04/05/06) lists the channel's videos, and the plan has a separate bullet for editing videos from it. This phase is backend-only, so "from the panel" can only mean which owner-only routes act on a video identified by the `public_id` the panel lists. Today there is no edit route, no `UpdateVideoDto` and no description/category/visibility/`published_at` column (Phase 03 only has `title`, set from the filename at `initiate`). This TD depends on TD-01 (publish needs `status = ready`, a title and a category), TD-03 (custom thumbnail) and TD-06 (panel listing). Ownership follows the Phase 03 rule: a video of another user answers `404`, same as a missing one.

**Options:**

### Option A: One partial-edit route reused by the panel and the detail view, plus explicit publish/unpublish action routes
- `PATCH /videos/{publicId}` edits `title`, `description`, `category_id` and `visibility` (partial body, owner-only). `POST /videos/{publicId}/publish` and `POST /videos/{publicId}/unpublish` apply the TD-01 transition and its checks; the custom thumbnail goes through its own multipart route (TD-03). The panel only lists (TD-06) and links each row to these routes.
- **Pros:** a single edit contract for both the panel and any other screen; the publish checks (`ready`, title, category) live in one transition, not in a generic update; each route has one authorization rule and one error set; no new concept beyond TD-01/03.
- **Cons:** publishing is a second call after editing; three routes to document and test instead of one.

### Option B: Option A plus panel bulk actions (publish, unpublish or change visibility of several videos in one call)
- **Pros:** fewer round-trips when managing many videos.
- **Cons:** not asked by the plan; partial-failure semantics (some ids invalid, not ready or not owned) need their own contract; larger Error Catalog and test matrix.

### Option C: A single `PATCH /videos/{publicId}` that also accepts the publication state (for example `published: true|false`)
- **Pros:** one route; the panel toggles publication with the same call used for the other fields.
- **Cons:** the publish preconditions are mixed into a generic update, so errors for fields and for the transition share one response; harder to give the transition its own authorization and status rules; the cross-field rule (visibility only meaningful when published) gets implicit.

**Recommendation:** Option A — it gives "edit from the panel" a precise backend meaning without inventing panel-only behavior: the panel lists (TD-06) and every action targets a video by `public_id` through the same owner-only edit and publication routes; keeping publish/unpublish as explicit transitions keeps the TD-01 invariants (`published_at` only when `ready`) in one place. Bulk actions can be added later as a revision if a client needs them.

**Decision:** A

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|----------------|--------|
| TD-01 | Backend | Publication model (visibility + draft → publish) | A — `visibility` + `published_at`, `status` unchanged | A |
| TD-02 | Backend | Video categories | A — seeded `categories` table + FK, read-only list | A |
| TD-03 | Backend | Custom thumbnail upload | A — multipart via API with server-side validation | A |
| TD-04 | Backend | Thumbnail delivery in listings | A — presigned GET URL per item | A |
| TD-05 | Backend | Panel engagement counters | A — denormalized counter columns default 0 | A |
| TD-06 | Backend | Listing pagination/filters/ordering | A — offset pagination with hard cap | A |
| TD-07 | Backend | Channel edit rules (nickname) | A — free change, validated, `409` on conflict | A |
| TD-08 | Backend | Anonymous access boundary | A — only categories + public channel page/list | A |
| TD-09 | Backend | Video editing from the panel (edit contract + publish actions) | A — `PATCH /videos/{publicId}` + explicit publish/unpublish routes | A |
