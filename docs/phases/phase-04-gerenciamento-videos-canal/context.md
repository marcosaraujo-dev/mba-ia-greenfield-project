---
kind: phase
name: phase-04-gerenciamento-videos-canal
sources_mtime:
  docs/project-plan.md: "2026-12-14T18:19:07-03:00"
  docs/decisions/technical-decisions-phase-04-gerenciamento-videos-canal.md: "2026-12-21T15:46:22-03:00"
  docs/phases/phase-04-gerenciamento-videos-canal/library-refs.md: "2026-12-22T10:08:22-03:00"
  docs/decisions/technical-decisions-openapi-docs-nestjs.md: "2026-12-14T18:19:07-03:00"
  docs/decisions/technical-decisions-next-frontend-msw-foundation.md: "2026-12-14T18:19:07-03:00"
  docs/decisions/technical-decisions-next-frontend-openapi-typing.md: "2026-12-14T18:19:07-03:00"
  docs/decisions/technical-decisions-next-frontend-config-base.md: "2026-12-14T18:19:07-03:00"
  docs/phases/phase-01-configuracao-base/context.md: "2026-12-14T18:19:07-03:00"
  docs/phases/phase-02-auth/context.md: "2026-12-14T18:19:07-03:00"
  docs/phases/phase-02-auth-frontend/context.md: "2026-12-14T18:19:07-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-15T15:00:51-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-14T18:19:07-03:00"
---

# phase-04-gerenciamento-videos-canal — Context

## Scope

**Phase name:** Gerenciamento de Vídeos e Canal

**Capabilities** (literal, `docs/project-plan.md`):

- Categorias de vídeo disponíveis na plataforma
- Edição das informações do vídeo: título, descrição, categoria e thumbnail customizada
- Visibilidade do vídeo: público (aparece para todos) ou unlisted (somente via link)
- Fluxo de rascunho → publicação
- Painel de gerenciamento de vídeos do canal (thumbnail, título, visualizações, likes, comentários, tempo de publicação e status)
- Edição de vídeos a partir do painel
- Edição das informações do canal: nickname, nome e descrição
- Página pública do canal com informações e listagem de vídeos

**Out of scope:** _Not specified in the plan._ Per the decisions doc: `next-frontend/` (panel and public channel screens) is out of scope for this phase (backend-only); anonymous viewing, stream and download by non-owners belong to Phase 05, and the producers of views/likes/comments to Phases 05/06.

**Deliverables:** edição completa de vídeos, rascunho/publicação, painel de gerenciamento, edição de canal, página pública do canal.

**Affected subprojects:** _No subproject is named in the Phase 04 block of the plan._ The decisions doc scopes the phase to `nestjs-project/` (backend).

**Deferred subprojects:** `next-frontend/` — out of scope for this phase (backend-only, per the decisions doc).

**Sequencing notes:** Depende de: Fase 02, Fase 03. Intro: "Edição das informações do vídeo, fluxo de rascunho e publicação, painel de administração do canal e página pública."

**Neighbors (for boundary detection only):**

- **Phase 03:** Upload de arquivos grandes sem travar o sistema, processamento automático do vídeo e geração de URL única.
- **Phase 05:** Página onde o usuário assiste ao vídeo com player funcional, descrição, sugestões e acesso anônimo.

## Decisions Index

| Ref | Source | Scope | Topic | Status | Decision | Libraries |
|-----|--------|-------|-------|--------|----------|-----------|
| phase-04-gerenciamento-videos-canal/TD-01 | phase | Backend | Publication Model — Visibility and Draft → Publish Flow | decided | A | — |
| ↳ | | | Last revision: 2026-12-21 — "TD-09" references in this TD mean `phase-03-videos/TD-09`; Option A unchanged | | | |
| phase-04-gerenciamento-videos-canal/TD-02 | phase | Backend | Video Categories — Source and Storage | decided | A | — |
| phase-04-gerenciamento-videos-canal/TD-03 | phase | Backend | Custom Thumbnail Upload | decided | A | `@types/multer` |
| ↳ | | | Last revision: 2026-12-21 — Library and limits fixed (Nest built-ins + `@types/multer`; JPEG/PNG/WebP, 2 MiB) | | | |
| phase-04-gerenciamento-videos-canal/TD-04 | phase | Backend | Thumbnail Delivery in Listings (Panel and Public Channel Page) | decided | A | — |
| phase-04-gerenciamento-videos-canal/TD-05 | phase | Backend | Engagement Counters in the Panel (Views, Likes, Comments) | decided | A | — |
| phase-04-gerenciamento-videos-canal/TD-06 | phase | Backend | Listing Contract — Pagination, Filters and Ordering | decided | A | — |
| phase-04-gerenciamento-videos-canal/TD-07 | phase | Backend | Channel Edit — Nickname, Name and Description Rules | decided | A | — |
| phase-04-gerenciamento-videos-canal/TD-08 | phase | Backend | Anonymous Access Boundary in Phase 04 | decided | A | — |
| phase-04-gerenciamento-videos-canal/TD-09 | phase | Backend | Video Editing From the Panel — Edit Contract and Publication Actions | decided | A | — |

_Source files:_

- phase-04-gerenciamento-videos-canal — `docs/decisions/technical-decisions-phase-04-gerenciamento-videos-canal.md` (scope_type: phase)

## Capability Coverage

| Capability (from project-plan.md) | Covered by |
|-----------------------------------|------------|
| Categorias de vídeo disponíveis na plataforma | phase-04-gerenciamento-videos-canal/TD-02 |
| Edição das informações do vídeo: título, descrição, categoria e thumbnail customizada | phase-04-gerenciamento-videos-canal/TD-03 |
| Visibilidade do vídeo: público (aparece para todos) ou unlisted (somente via link) | phase-04-gerenciamento-videos-canal/TD-01, phase-04-gerenciamento-videos-canal/TD-08 |
| Fluxo de rascunho → publicação | phase-04-gerenciamento-videos-canal/TD-01 |
| Painel de gerenciamento de vídeos do canal (thumbnail, título, visualizações, likes, comentários, tempo de publicação e status) | phase-04-gerenciamento-videos-canal/TD-04, phase-04-gerenciamento-videos-canal/TD-05, phase-04-gerenciamento-videos-canal/TD-06 |
| Edição de vídeos a partir do painel | phase-04-gerenciamento-videos-canal/TD-09 |
| Edição das informações do canal: nickname, nome e descrição | phase-04-gerenciamento-videos-canal/TD-07 |
| Página pública do canal com informações e listagem de vídeos | phase-04-gerenciamento-videos-canal/TD-04, phase-04-gerenciamento-videos-canal/TD-06, phase-04-gerenciamento-videos-canal/TD-08 |

## Decisions Detail

### phase-04-gerenciamento-videos-canal/TD-01

**Recommendation:** it keeps the Phase 03 pipeline contract intact (as TD-09 anticipated), gives the panel a timestamp for free and makes illegal states checkable (`published_at` only when `ready`). The word "draft" in the API is defined as `published_at IS NULL`.
**Libraries:** —

**Revisions:**
- 2026-12-21 — The two references to "TD-09" in this TD (Option A Pros, Recommendation) mean `phase-03-videos/TD-09` (worker lifecycle/retry), not the local TD-09 of this document. Option A unchanged. Rationale: Clarification of a reference made ambiguous when the local TD-09 was added (plan-validate AMB-3).

### phase-04-gerenciamento-videos-canal/TD-02

**Recommendation:** a seeded table keeps integrity and makes Fase 05 suggestions a simple FK match; an admin CRUD is out of scope because the plan only asks for categories "disponíveis". The category is optional on drafts and required to publish (TD-01).
**Libraries:** —

### phase-04-gerenciamento-videos-canal/TD-03

**Recommendation:** images are small, so passing them through the API is cheap and is the only option that validates content before it is stored; a separate `custom_thumbnail_key` protects it from the worker's overwrite. Library choice for the interceptor/magic bytes is confirmed in `/plan-resolve` via context7.
**Libraries:** `@types/multer`

**Revisions:**
- 2026-12-21 — Library and limits fixed: Nest built-ins only (`FileInterceptor` over multer 2.1.1 from `@nestjs/platform-express`, `ParseFilePipe` with `MaxFileSizeValidator` and `FileTypeValidator`, which detects the type from the file's magic number); the only new package is `@types/multer` (devDependency). Limits: JPEG, PNG and WebP; maximum 2 MiB (2,097,152 bytes). Rationale: values left open in the recommendation; confirmed by the user in /plan-resolve (AMB-2).
- 2026-12-22 — Superseded in SI-04.9: `FileTypeValidator` was replaced by `ThumbnailFileValidator` + `detectImageType` (see `library-refs.md`, item Deviation, and the TD-03 revision in `docs/decisions/`).

### phase-04-gerenciamento-videos-canal/TD-04

**Recommendation:** it follows the delivery model already decided in Phase 03, needs no new route, and keeps all objects private; stable/cacheable thumbnail URLs can be revisited when a CDN enters the architecture.
**Libraries:** —

### phase-04-gerenciamento-videos-canal/TD-05

**Recommendation:** it fixes the panel contract now at the cost of three integer columns, and avoids per-row aggregates in a listing that will also be sorted by those values. Phases 05/06 only have to maintain the counters.
**Libraries:** —

### phase-04-gerenciamento-videos-canal/TD-06

**Recommendation:** the panel is a table that needs totals and filters, channel sizes in this project stay small, and offset keeps one uniform contract for both listings; keyset can replace it later behind the same endpoint if channels get large.
**Libraries:** —

### phase-04-gerenciamento-videos-canal/TD-07

**Recommendation:** it implements the bullet with the smallest model; the uniqueness check relies on the existing DB constraint (race-safe) mapped to a domain `409`. Cool-down/reservation can be added later as a revision if abuse appears.
**Libraries:** —

### phase-04-gerenciamento-videos-canal/TD-08

**Recommendation:** it stays inside the Phase 04 bullets and leaves a clean seam for Fase 05, which will widen access deliberately (as TD-12 of Phase 03 already anticipated).
**Libraries:** —

### phase-04-gerenciamento-videos-canal/TD-09

**Recommendation:** it gives "edit from the panel" a precise backend meaning without inventing panel-only behavior: the panel lists (TD-06) and every action targets a video by `public_id` through the same owner-only edit and publication routes; keeping publish/unpublish as explicit transitions keeps the TD-01 invariants (`published_at` only when `ready`) in one place. Bulk actions can be added later as a revision if a client needs them.
**Libraries:** —

## Inherited Decisions Detail

### phase-01-configuracao-base/TD-01

**Recommendation:** Option A (@nestjs/config) — Official, core-team-maintained, guaranteed NestJS 11 compatibility. The `registerAs()` factory pattern solves the TypeORM CLI sharing problem: the factory function can be imported as a plain function by `data-source.ts` while also serving as a DI injection token inside NestJS. Building a custom module recreates solved functionality; third-party packages carry maintenance risk.
**Libraries:** `@nestjs/config@^4.x`

### phase-01-configuracao-base/TD-02

**Recommendation:** Option A (Joi) — First-class integration with `@nestjs/config` via `validationSchema`, requiring zero custom wiring. Handles string-to-number coercion natively. Using a different tool for env validation vs. request validation is reasonable — env config is validated once at startup, DTOs are validated per-request. Zod is elegant but adds a third validation paradigm to the project.
**Libraries:** `joi@^17.x`

### phase-01-configuracao-base/TD-03

**Recommendation:** Option B (Namespaced/grouped with registerAs) — The project roadmap explicitly calls for auth, email, and storage in upcoming phases. Namespaced configs provide clear file boundaries per domain, typed injection via `ConfigType<typeof databaseConfig>`, and natural scalability. The `registerAs()` factory is dual-purpose: DI token inside NestJS and plain importable function for `data-source.ts`. Initial files for Phase 01: `src/config/database.config.ts`, `src/config/app.config.ts`.
**Libraries:** —

### phase-01-configuracao-base/TD-04

**Recommendation:** Option A (Shared registerAs factory) — Natural outcome of choosing `@nestjs/config` with `registerAs`. The factory is already callable by design. `data-source.ts` imports it, calls `dotenv.config()`, then calls the factory. Zero duplication, minimal code, no extra abstraction.
**Libraries:** `dotenv` (transitive via `@nestjs/config`)

### phase-02-auth/TD-01

**Recommendation:** Argon2id — For a greenfield project in 2026, Argon2id is the OWASP-recommended choice. The native build dependency is a one-time Docker setup cost. The project has no legacy constraints favoring bcrypt. OWASP minimum: 19MiB memory, 2 iterations.
**Libraries:** `argon2@^0.41.x`

### phase-02-auth/TD-02

**Recommendation:** Option A (@nestjs/passport) — The project plan includes only email/password auth for now, but the plugin architecture costs little and future phases may add social login. Aligns with official NestJS docs, making onboarding and maintenance easier.
**Note:** Decision deliberately diverged from the Recommendation during implementation — custom guards were preferred over `@nestjs/passport` to keep the dependency surface smaller; social login is not on the near-term roadmap, so the plugin-architecture benefit did not justify the extra abstraction layer.
**Libraries:** `@nestjs/jwt@^11.0.0`

### phase-02-auth/TD-03

**Recommendation:** Option A (Refresh Token Rotation) — Provides the strongest security model with automatic theft detection. The DB write overhead is acceptable for a video platform (auth refresh is infrequent vs. video operations). PostgreSQL is already in the stack, so no new infrastructure needed. Race conditions can be mitigated with a short grace period for the old token.
**Libraries:** —

### phase-02-auth/TD-04

**Recommendation:** Option B (Random Opaque Tokens in DB) — Revocability is important: when a user requests a new password reset, previous tokens should be invalidated. The DB table is trivial to implement, and the tokens table can also serve future needs (e.g., API keys). Keeps email tokens decoupled from the JWT auth system.
**Libraries:** —

### phase-02-auth/TD-05

**Recommendation:** Option A (@nestjs-modules/mailer) — Best NestJS integration with minimal boilerplate. Supports SMTP (matching the architecture diagram), works with MailHog/Mailpit for local development without external dependencies, and scales to any SMTP provider in production. Template engine support (Handlebars) simplifies email formatting. No vendor lock-in.
**Libraries:** `@nestjs-modules/mailer@^2.x`, `handlebars@^4.x`

### phase-02-auth/TD-06

**Recommendation:** Option A (class-validator + class-transformer) — This is a backend-only project (no shared schemas with frontend), so Zod's single-source-of-truth advantage is less impactful. class-validator is the documented NestJS approach, and the project already uses decorators extensively (TypeORM entities, NestJS DI). Fewer integration surprises with NestJS 11.
**Libraries:** `class-validator@^0.14.x`, `class-transformer@^0.5.x`

### phase-02-auth/TD-07

**Recommendation:** Option A (Custom Domain Exception Filter) — Provides machine-readable error codes that the Next.js frontend can switch on, without the overhead of RFC 9457's URI-based type system. The project is single-consumer (first-party frontend), so a simple `{ statusCode, error, message }` format with domain codes balances clarity and simplicity. The custom filter cost is low — two small files.
**Libraries:** —

### phase-02-auth/TD-08

**Recommendation:** Option A (@nestjs/throttler) — Native NestJS integration is decisive: the guard system allows scoping rate limiting to `AuthModule` only via module-level `APP_GUARD`, with `@SkipThrottle()` for exemptions. The project is single-instance with no distributed requirements, so in-memory storage is sufficient. Using express-rate-limit would bypass NestJS's DI and guard lifecycle for no clear benefit.
**Libraries:** `@nestjs/throttler@^6.x`

### phase-02-auth/TD-09

**Recommendation:** Option B (Opaque) — Since DB lookup is mandatory (TD-03), JWT signature adds no security value. Opaque tokens are shorter, leak no data, and are simpler to generate.
**Note:** Decision deliberately diverged from the Recommendation — JWT was kept to reuse the access-token signing/verification infrastructure (`@nestjs/jwt`), trading token size and base64-readability for a single token format across the codebase.
**Libraries:** `@nestjs/jwt@^11.0.0`

### phase-02-auth/TD-10

**Recommendation:** Option A — The platform is a video sharing service with URL-based channel handles. A strict `[a-z0-9_]` allowlist is the simplest and most portable choice: no extra dependencies, no edge cases around hyphen positioning, and the `user_<random>` fallback provides a valid handle even for extreme email prefixes. Hyphens can always be added in a future iteration if user feedback justifies it.
**Libraries:** —

### phase-02-auth-frontend/TD-01

**Recommendation:** Three reasons. (1) **Architectural fit.** The strict-BFF model in `next-frontend-config-base/TD-03` already nominates the Route Handler as the only NestJS caller; cookie-based sessions are the natural match, and Auth.js's framework adds layers between the BFF and the cookie that buy nothing because the backend is the auth authority — Auth.js's value (DB adapters, OAuth providers, magic-link, `getServerSession` helpers) is mostly unused in this configuration. (2) **Smaller blast radius.** A ~50-LOC session helper is grep-friendly, debuggable, and test-friendly via the existing MSW+BFF integration test pattern; a misconfigured Auth.js callback is a longer fault-isolation loop. (3) **Compatibility with Next.js 16 / React 19.** Built-in `next/headers` `cookies()` is the canonical primitive both runtimes already use; Auth.js v5 versions track Next.js majors with a lag, adding compatibility risk that Option A does not have. Option C is rejected as unsafe (`localStorage` for refresh tokens) and architecturally regressive (loses RSC personalization).
**Libraries:** —

### phase-02-auth-frontend/TD-02

**Recommendation:** Three reasons. (1) **Defense in depth on the cookie content** — `httpOnly` blocks JS, encryption blocks accidental log/proxy inspection; the marginal cost is one ~3KB dep. (2) **Single cookie to manage** simplifies logout (one `session.destroy()` call) and avoids the orphan-cookie failure mode of Option A. (3) **Room to carry minimal user metadata** (`userId`, `email`, `channelSlug`) lets `app/layout.tsx` RSC render the authenticated chrome (avatar, channel name) without a per-render `/auth/me` round-trip — Phase 04+ gains compound here. Option A is a viable downgrade if the team rejects `iron-session` for any reason; the migration A→B (or B→A) is a one-Route-Handler refactor with no test changes downstream because the BFF interface is unchanged. Option C is rejected: it solves a problem (server-side revocation) the project does not have at the cost of infrastructure the project does not own.
**Libraries:** iron-session

### phase-02-auth-frontend/TD-03

**Recommendation:** The single-flight detail is non-trivial and goes in the helper from day one — tested by MSW with a "two concurrent intercepted upstream calls; one refresh expected" assertion. Option B's client-driven pattern is rejected because it doesn't replace Option A (RSC still needs server-side refresh) — adopting B means doing both. Option C's pre-emptive timer is rejected because the failure modes (multiple tabs, sleep/wake) outweigh the latency saving and force a `"use client"` shell near the root.
**Libraries:** —

### phase-02-auth-frontend/TD-04

**Recommendation:** Three reasons. (1) **Decoupled from TD-05** — works with Route Handlers OR Server Actions; the form code does not change if TD-05 is revisited later. (2) **Aligned with shadcn's canonical form primitive** — the project already commits to `radix-nova` shadcn (`components.json`); `npx shadcn@latest add form` produces react-hook-form wrappers; choosing react-hook-form means using the supported primitive instead of hand-rolling around it. (3) **Zod-first developer ergonomics match the rest of the FE foundation** — `next-frontend-config-base/TD-01` chose Zod 4 for env; the same schemas-as-source-of-truth pattern carries to forms with zero new validator paradigm. Option B is rejected for impedance with shadcn's primitive and for over-investing in progressive-enhancement that the strict-BFF model does not require. Option C is rejected for the per-field boilerplate and the loss of client-side feedback on a project that values quick, type-safe form iteration.
**Libraries:** react-hook-form, @hookform/resolvers

### phase-02-auth-frontend/TD-05

**Recommendation:** Three reasons. (1) **Strict-BFF alignment.** `next-frontend-config-base/TD-03` named Route Handlers as the BFF surface; Option A keeps every mutation visible under `app/api/**`. (2) **Test scaffold already exists** — `next-frontend/CLAUDE.md` § Testing and `next-frontend-msw-foundation` were authored for Route-Handlers-as-functions; Option A reuses them with zero invention. (3) **Single mutation surface** — Phase 02 sets the precedent for Phases 03–07; uniformity beats per-mutation idiom-picking when the cost of inconsistency compounds (Option C). Option B has real ergonomic appeal for the simplest forms but fragments the BFF surface and forces test-pattern reinvention; if the team later wants progressive enhancement for specific forms, the migration A→B is per-form and doesn't require touching unrelated routes — A is the safer default and the cheaper baseline.
**Libraries:** —

### phase-02-auth-frontend/TD-06

**Recommendation:** Two reinforcing reasons. (1) **No first-render flicker, no round-trip** — the session is delivered in the same response as the page HTML; the Client Provider hydrates with the correct initial state; users never see "Login" briefly turn into their avatar. (2) **No new BFF endpoint** — the cookie is the source of truth, RSC reads it, the Provider broadcasts it; the BFF surface stays minimal. The `router.refresh()` requirement after mid-session mutations is a small price (one line in the relevant mutation handler) for the structural benefits. Option B is rejected for the double-read-and-flicker; Option C is dominated by Option B and rejected.
**Libraries:** —

### phase-02-auth-frontend/TD-07

**Recommendation:** Three reasons. (1) **First-paint-correct** — the user sees the right outcome on the first paint, no skeleton, no flicker. (2) **Single integration pattern across both flows** — confirmation is RSC-only; reset is RSC + Client form (TD-04, TD-05 patterns reused) — both share the "RSC owns the token, Client Component owns the input" split. (3) **Email-prefetch behavior** is solved at the backend's idempotent-confirmation level (a small note for `/plan-build` to confirm; not a separate TD). Option B's Route-Handler-as-link-target adds redirects for no clean gain. Option C is dominated.
**Libraries:** —

### phase-03-videos/TD-01

**Recommendation:** it has the official NestJS integration and built-in retry/backoff/job-id idempotency that the failure handling in TD-09 needs; the cost is one extra container. pg-boss is a valid zero-infra alternative if the user prefers fewer services.
**Libraries:** `@nestjs/bullmq`, `bullmq`

### phase-03-videos/TD-02

**Recommendation:** it keeps the 10GB off the API and gives resume for free from the storage's own part ledger. Suggested parameters (limits, to confirm): part size 64 MiB (160 parts for 10 GiB, far below the 10,000-part S3 limit and above the 5 MiB minimum), maximum file size `10 GiB` configured through env, declared size recorded at `initiate` and verified with `HeadObject` after completion.
**Libraries:** —

**Revisions:**
- 2026-12-15 — Parameters fixed: maximum file size 10 GiB (10,737,418,240 bytes), part size 64 MiB, presigned part-URL expiry 1 hour. Rationale: the plan bullet says "10GB" without a unit; values confirmed by the user in /plan-resolve (AMB-1).

### phase-03-videos/TD-03

**Recommendation:** a single, authorized, testable transition that does not depend on provider-specific event features of the (now fragmented) MinIO images.
**Libraries:** —

### phase-03-videos/TD-04

**Recommendation:** it preserves the MinIO decision from the plan with a verified pull; the pinned tag and the exact multipart/`ListParts`/`Range` behaviour are confirmed by real integration tests in the storage SI. Option B is the fallback if the fork becomes unavailable.
**Libraries:** `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`

### phase-03-videos/TD-05

**Recommendation:** the only option that works inside the container (tests, worker) and for an external client without host hacks; the contract (keys, Joi rules, compose and `.env.example` entries) is defined in the plan.
**Libraries:** —

### phase-03-videos/TD-06

**Recommendation:** process isolation as in the architecture diagram without duplicating domain code.
**Libraries:** —

### phase-03-videos/TD-07

**Recommendation:** avoids the 10GB copy and the deprecated wrapper; fall back to Option B only for a file whose layout cannot be probed remotely. No transcoding is in the Phase 03 scope. Frame choice (e.g. a point inside the video, with a fallback for very short videos) is an implementation detail resolved in the plan.
**Libraries:** —

### phase-03-videos/TD-08

**Recommendation:** short, non-guessable URLs without a new dependency, with uniqueness guaranteed by the database constraint.
**Libraries:** —

### phase-03-videos/TD-09

**Recommendation:** it matches the plan's wording with the smallest model and leaves publication to Phase 04; the lifecycle and retry numbers (e.g. 3 attempts, exponential backoff) are recorded in the plan. Enqueue and DB update are not atomic (Redis vs PostgreSQL), so the `complete` transition is ordered so that a failed enqueue leaves the video retryable.
**Libraries:** —

**Revisions:**
- 2026-12-15 — Retry policy fixed: 3 attempts with exponential backoff. Rationale: values were left as "e.g." in the recommendation; confirmed by the user in /plan-resolve (AMB-1).

### phase-03-videos/TD-10

**Recommendation:** range support comes from the storage itself, the API stays out of the data path, and the authorization decision (TD-12) stays in the API. Streaming and download are verified with real `Range` requests expecting `206`.
**Libraries:** —

**Revisions:**
- 2026-12-15 — Stream and download routes return 200 with a JSON body {url, expiresAt} (no 302 redirect); presigned GET URL expiry 1 hour. Rationale: a redirect could be re-hit on every player seek and hit the throttler; confirmed by the user in /plan-resolve (AMB-3, AMB-1).

### phase-03-videos/TD-11

**Recommendation:** video routes get an explicit, higher, configurable limit instead of being unprotected; the value is defined in the plan. Option A is acceptable if a simpler path is preferred.
**Libraries:** `@nestjs/throttler`

**Revisions:**
- 2026-12-15 — Video routes limit fixed: 60 requests per 60 s per client (named throttler, configurable through env). Rationale: value was left to the plan; confirmed by the user in /plan-resolve (AMB-1).

### phase-03-videos/TD-12

**Recommendation:** it satisfies the Phase 03 bullets (streaming and download by the user who uploaded) without anticipating Phases 04 and 05; widening access is a deliberate change in those phases.
**Libraries:** —

### openapi-docs-nestjs/TD-01

**Recommendation:** é a única opção que preserva as decisões anteriores (`class-validator` em TD-06 de phase-02-auth) sem re-platform; o CLI plugin com `classValidatorShim: true` aproveita os decoradores `class-validator` existentes para inferir schemas, mantendo o boilerplate baixo. Nestia tem mérito técnico real mas o custo de migração do stack de validação inviabiliza-a sem uma decisão upstream de supersede de TD-06. Manual authoring é descartado.
**Libraries:** @nestjs/swagger

### openapi-docs-nestjs/TD-02

**Recommendation:** o custo marginal sobre Option A é apenas um npm script (~15 linhas) e o benefício é uma fundação correta para futura integração FE (codegen offline) sem perder a UI interativa que dev/QA usam. Option B sozinho pune a experiência de desenvolvimento em dev/local; Option A sozinho compromete o pipeline de codegen futuro. Combinar é dominante.
**Libraries:** —

### openapi-docs-nestjs/TD-03

**Recommendation:** alinha com a postura defensiva já estabelecida em phase 02 e não compromete consumidores legítimos (o `openapi.json` commitado em TD-02 cumpre o papel de "spec consultável fora da UI"). Re-abrir como Option A ou C é trivial no futuro se um caso de uso de API pública aparecer.
**Libraries:** —

### next-frontend-msw-foundation/TD-01

**Recommendation:** Three reasons. (1) **MSW's own best-practice recommends it** — the project should not invent its own scheme when the official one is documented and matches the codebase's domain orientation. (2) **Domain ownership tracks the codebase**, not the project plan — `components/`, `app/api/`, and any future feature folders will be organized by domain (auth, videos, channels), so handler files mirror that vocabulary and remain stable as phases come and go. (3) **Append-only growth with minimal merge conflicts** — each phase touches a new file plus one line in the barrel, which is the smallest practical concurrent-PR footprint. Option A is acceptable through Phase 02 alone (~5–7 endpoints) but accumulates costs that B avoids from day one; bootstrapping directly into B costs one extra file and one barrel and pays off by Phase 03. Option C's phase coupling is rejected outright — domain-by-phase is a category error.
**Libraries:** —

### next-frontend-msw-foundation/TD-02

**Recommendation:** The browser worker is a future capability with no documented current consumer; wiring it now (Option B) is speculative investment, and wiring it incoherently (Option C) actively misleads developers into thinking interception works when it doesn't under strict BFF. Option A keeps the foundation minimal, aligns 1:1 with everything CLAUDE.md and the existing rules currently document, and is non-breaking to extend.
**Libraries:** —

### next-frontend-msw-foundation/TD-03

**Recommendation:** Reasons: (1) **Option B's determinism + readability is the right baseline** — every fixture in Phase 02 (5–7 endpoints, single-record-mostly) is naturally hand-written, and the diff-revealing override pattern is the highest-value benefit. (2) **Bulk-collection cases will arrive (Phase 07 home page grid, Phase 06 comment threads) and inline hand-written lists of 20+ items are genuinely tedious** — keeping faker available as a scoped tool is pragmatic. (3) **Per-fixture local seeding eliminates the global-cursor pitfall** that makes Option C structurally fragile — using `faker.seed(N)` immediately before a collection-builder run scopes the determinism to that fixture and isolates it from upstream changes to other factories.
**Libraries:** —

### next-frontend-msw-foundation/TD-04

**Recommendation:** The user's "import only what it needs" requirement is satisfied at the *authoring* layer by TD-01 (per-domain files; each phase adds one file). At the *runtime* layer, loading all handlers is the canonical MSW v2 model and imposes no cost on tests that don't fetch the extra URLs. `onUnhandledRequest: "error"` enforces that a phase's test cannot accidentally invoke a route outside its scope (the fetch fails loudly with "no handler matched"), which is the strongest version of "stays inside its phase" available. Option B's per-suite composition pays real boilerplate cost for an explicitness gain that TD-01 already provides at a different layer. Option C invents a Vitest-projects-shaped problem for a phase-shaped concern.
**Libraries:** —

### next-frontend-openapi-typing/TD-01

**Recommendation:** Three reinforcing reasons. (1) **Strict BFF makes the SDK surface valueless on the client.** Only Route Handlers ever call the upstream Nest; they already use `fetch` (Next 16's caching extensions sit on top of native `fetch`); a generated SDK adds a third client style to learn for zero functional gain. (2) **Types-first matches the rest of the FE foundation.** Env validation is Zod-derived types; component variants are `cva` types; both are TS-first with zero generated runtime. `paths` is the natural extension — one `.d.ts` file imported wherever the contract is touched. (3) **MSW typing is solved by the same `paths` symbol.** Hand-written handlers in `mocks/handlers.ts` type their resolver returns off `paths["/videos"]["get"]["responses"][200]`, giving the contract guarantee without orval/kubb's verbose generated handlers (which would be overridden per-test anyway). The marginal cost of adding `openapi-fetch` (~6KB, server-side only) is small enough that we recommend the **types + thin-client** pair, not types alone — `openapi-fetch` removes the `fetch(API_URL + path, { method, headers, body })` boilerplate in each Route Handler while staying within the BFF model. Options B/C/D may be revisited if (a) client-side data-fetching enters the stack with TanStack Query and per-endpoint hooks are wanted, or (b) the API grows beyond ~20 operations and per-call boilerplate becomes painful.
**Libraries:** openapi-typescript, openapi-fetch

### next-frontend-openapi-typing/TD-02

**Recommendation:** Three reasons. (1) **Preserves the compose-stack independence** that `next-frontend-config-base/TD-03` Context calls out as the current architecture — neither subproject's compose file references the other. (2) **Drift is eliminated structurally when paired with TD-03's CI freshness check** — the check runs the sync script and asserts no diff on either `openapi.json` or `types.gen.ts`, so a backend PR that forgets to re-sync fails CI with a clear message. (3) **The committed local file is a real artifact in PR review** — reviewers see the contract change in `next-frontend/openapi.json`'s diff at the same time as the backend change, doubling the visibility (an `openapi.json`-only diff in a feature PR is a red flag for accidental drift). Option A is acceptable as a pre-CI fallback; Option C is rejected because the cross-stack file dependency in `docker-compose.yaml` introduces coupling that the current architecture explicitly avoids, and the "no drift" gain over B is small once TD-03 lands.
**Libraries:** —

### next-frontend-openapi-typing/TD-03

**Recommendation:** It is the only option that makes contract drift _both_ visible (in PR diffs) _and_ impossible to merge accidentally (CI fail). The complexity premium over Option A is one CI step. Option B's "no committed artifacts" purity is poorly paid for in a monorepo where the cross-subproject build coupling becomes a real ergonomic cost, and it wastes the PR visibility that TD-02 Option B's committed `openapi.json` is specifically designed to deliver. Option A is acceptable as a temporary state until the CI pipeline lands; downgrading from C to A is reversible (just remove the CI step) but upgrading to C later requires explaining `types.gen.ts` history in a separate commit. Start at C. Apply the same script-and-check pattern to any future generated artifact (e.g., if `openapi-fetch` is wrapped, the wrapper file is hand-written; the only generated artifact remains `types.gen.ts`).
**Libraries:** —

### next-frontend-openapi-typing/TD-04

**Recommendation:** It is the only option that (i) handles pass-through and reshape with the same mechanism, (ii) gives a single grep target for "what shape does the BFF expose", and (iii) decouples Component imports from App Router file paths (Components import `from "@/lib/api/contracts"`, not `from "@/app/api/videos/route"`). Option B is theoretically minimal but fragile against Next's actual RSC/Client/Route-Handler typing; Option C scatters the contract surface and creates drift opportunities. The "long file" concern is bounded — for the scope of StreamTube, the BFF will likely have <30 contract aliases at peak; sectioning by feature header comments is sufficient. Make `lib/api/contracts.ts` the only file that imports `paths` from `types.gen.ts` (lintable later); every other consumer imports from `contracts.ts`.
**Libraries:** —

### next-frontend-openapi-typing/TD-05

**Recommendation:** Reasons: (1) **Determinism over auto-generation** — BFF integration tests assert on specific values; randomized fixtures are anti-helpful. (2) **Coherence with TD-01 recommendation** — `openapi-typescript`'s `paths` type is the single contract anchor; reusing it in MSW handlers means "spec ↔ handler ↔ assertion" is one type chain. (3) **Scale fit** — Phase 02 introduces few endpoints; the manual cost is negligible at this stage. If the API grows to dozens of endpoints and authoring overhead becomes real, this TD can be superseded with a Kubb-or-hey-api MSW plugin without touching TD-01's `paths` import sites (the generator just produces additional handler files; the existing manual handlers stay valid). Option B locks the project into a heavier TD-01 choice for marginal mock-authoring savings; Option C is Option A with an unnecessary detour.
**Libraries:** —

### next-frontend-config-base/TD-01

**Recommendation:** Three converging reasons: (1) **Type-inference matches the FE's strict-TS culture** — `lib/env.ts` exports a typed `env` object with no `as` casts, satisfying the project's "Type Safety" working principle. (2) **Ecosystem gravity in Next.js / React 19** — Zod is the de-facto schema language for App Router (Server Actions inputs, form resolvers, future contract validation), so introducing it once at the env layer compounds value for forms in Phase 02+. (3) **Direct enablement of TD-02 Option A (`@t3-oss/env-nextjs`)** — t3-env's first-citizen validator. Backend parity with Joi is not load-bearing: env schemas are not shared FE↔BE (different runtimes, different key sets); two validators across two subprojects is a bounded cost.
**Libraries:** zod

### next-frontend-config-base/TD-02

**Recommendation:** The only option that combines (i) **type-level NEXT_PUBLIC_ prefix enforcement**, (ii) **runtime Proxy-based leak detection**, and (iii) **single-file, single-import-path consumer ergonomics**. Option B reaches roughly the same _structural_ outcome at higher implementation and maintenance cost, with a weaker guarantee (no prefix enforcement, no proxy). Option C is unsafe at any non-trivial team size. The marginal cost over B is one ~3KB dep — well-spent for the strongest boundary among the three.
**Libraries:** @t3-oss/env-nextjs

### next-frontend-config-base/TD-03

**Recommendation:** Aligned with the BFF testing strategy and architectural commitment already documented in `next-frontend/CLAUDE.md` (Route Handlers as the only NestJS caller; BFF tests stub `fetch` via MSW). Eliminates CORS, eliminates public exposure of the backend URL, and produces the smallest correct foundation. Option B's `NEXT_PUBLIC_API_URL` is a future-proofing concession with no current consumer — and adding a public key later is a non-breaking change, while removing one is breaking. Option C ties a foundational decision to infra work explicitly deferred elsewhere. The Docker networking gap (how server-in-container resolves the backend) is a separate orthogonal decision, surfaced below.
**Libraries:** —

## Inherited Conventions

- Backend config uses `@nestjs/config` with namespaced `registerAs(name, () => ({...}))` factories — one file per domain in `src/config/`. _(from phase 01)_
- Env variables are validated by a Joi schema in `src/config/env.validation.ts`, passed to `ConfigModule.forRoot({ validationSchema, validationOptions: { allowUnknown: true, abortEarly: false } })`. _(from phase 01)_
- Config is injected into modules via `ConfigType<typeof xxxConfig>` and `@Inject(xxxConfig.KEY)`; the same factory is importable as a plain function for non-DI contexts... _(from phase 01)_
- `data-source.ts` loads `.env` via `import 'dotenv/config'` at the top, then imports `databaseConfig` and calls it as a plain function. _(from phase 01)_
- Database connection parameters (host, port, etc.) are sourced from a single `databaseConfig` factory — never duplicated between `AppModule` and `data-source.ts`. _(from phase 01)_
- `TypeOrmModule.forRootAsync` is used (not `forRoot`), with `imports: [ConfigModule]`, `inject: [databaseConfig.KEY]`, `useFactory` returning options including `autoLoadEntities: true`, `synchronize: false`. _(from phase 01)_

## Inherited Deferred Capabilities

| Capability | Status | Origin phase | Rationale |
|-----------|--------|--------------|-----------|
| Telas de frontend | deferred | phase-01-configuracao-base | `next-frontend/` is not initialized in this phase; UI surfaces start in a later phase. |
| Telas de cadastro, login, confirmação de conta e recuperação de senha | deferred | phase-02-auth | `next-frontend/` is not initialized in this phase; UI surfaces start in a later phase. |
| "Confirmação de conta via e-mail com link de ativação" | deferred | phase-02-auth-frontend | deferred_to_next_phase — UI landing screen de-scoped 2026-05-14; FE confirmation flow (TD-07) picked up by a future phase. BE side unchanged in `phase-02-auth`. |
| "Logout" | deferred | phase-02-auth-frontend | deferred_to_next_phase — logout button lives inside authenticated chrome (typically Phase 04). Phase 02 still implements POST `/api/auth/logout` (BFF route handler + `session.destroy()`) so the contract is ready when the chrome lands. |
| "Recuperação de senha (destination screen / set-new-password)" | deferred | phase-02-auth-frontend | deferred_to_next_phase — `/forgot-password` ships this phase sending the e-mail; the reset-password destination screen is absent from Figma → link destination remains a 404 until a later phase delivers the screen via `/screen-inventory` extension run. Documented as a known gap. |
| "Telas de cadastro, login, confirmação de conta e recuperação de senha" | deferred | phase-02-auth-frontend | a tela de confirmação da conta não será implementada nesta fase corrente, será adiada — the umbrella bullet's full coverage requires the confirmação and reset-password destination screens; both are deferred per Non-UI rows above. The 3 ship-this-phase telas (signup, login, forgot-password) are inventoried and covered by their own verbs; the umbrella bullet itself is deferred to the phase that lands the missing screens. |
| Limpeza automática de uploads e rascunhos abandonados (expiração de multipart e de drafts) | deferred | phase-03-videos | Fora do escopo da Fase 03: apenas o endpoint de abort; limitação conhecida (AMB-2) |

## UI Inventory

_No screen inventory — UI↔API sync deferred. Run /screen-inventory 4 and then rerun /plan-context <arg> to activate UI checks._

## Non-UI / Deferred Capabilities

_None._

## Testing Requirements

### nestjs-project

Source: `testing-guide-nestjs-project` § 3 Feature Implementation Checklist.

| Artifact type | Required layers |
|---------------|-----------------|
| Entity (`*.entity.ts`) | Integration: constraints, defaults, `select: false` |
| Service with branching + DB | Unit: branch logic (mock repo) + Integration: DB contract |
| Service with DB only (no branching) | Integration: DB contract |
| Service with configured lib (JWT, cache) | Unit: real lib with test config |
| Service with side-effect dep (email, storage) | Integration: real capture service (Mailpit) or local adapter |
| Module with configured imports | Unit: compilation test |
| Controller | E2E only — do NOT write unit tests |
| DTO | E2E: one validation wiring test per endpoint |
| Guard (delegates to service for business logic) | E2E + Unit if complex internal logic |
| Guard (simple, delegates to Passport) | E2E only |
| Pipe (custom transformation/validation) | Unit |
| Interceptor (response transform, logging) | Unit and/or E2E |
| Exception Filter | Unit + E2E |
| Middleware | E2E |

### next-frontend

_Deferred subproject — testing requirements will be defined when the testing-guide skill is applied to a frontend phase (out of scope for Phase 04)._
