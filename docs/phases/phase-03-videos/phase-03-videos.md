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

### SI-03.1 — Infra: dependências, configuração e Docker Compose (Redis e MinIO)

**Description:** Instala as bibliotecas de fila e storage, cria os namespaces de configuração (`storage`, `redis`, `videos`) com validação Joi e sobe Redis e MinIO no Compose, com `ffmpeg` disponível na imagem — base de toda a fase.

**Technical actions:**

1. Instalar em `nestjs-project/package.json` `@nestjs/bullmq`, `bullmq`, `@aws-sdk/client-s3` e `@aws-sdk/s3-request-presigner` nas versões do cache `library-refs.md` (per `phase-03-videos/TD-01`, `phase-03-videos/TD-04`); `@nestjs/throttler` já está instalado (per `phase-03-videos/TD-11`)
2. Criar `src/config/storage.config.ts` (`registerAs('storage')`: `STORAGE_ENDPOINT` interno, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_BUCKET`) (per `phase-03-videos/TD-05`), `src/config/redis.config.ts` (`REDIS_HOST`, `REDIS_PORT`) (per `phase-03-videos/TD-01`) e `src/config/videos.config.ts` (`VIDEO_MAX_SIZE_BYTES`=10737418240, `VIDEO_PART_SIZE_BYTES`=67108864, `VIDEO_URL_EXPIRATION_SECONDS`=3600, `VIDEO_THROTTLE_LIMIT`=60, `VIDEO_THROTTLE_TTL_SECONDS`=60) (per `phase-03-videos/TD-02`, `phase-03-videos/TD-10`, `phase-03-videos/TD-11`); registrar os três em `load` do `ConfigModule` no `AppModule`
3. Estender `src/config/env.validation.ts` com as regras Joi das novas variáveis (endpoints como URI, credenciais e bucket obrigatórios, numéricas com os defaults acima) e documentá-las em `.env.example` usando nomes de serviço do Compose como host (`http://minio:9000`, `REDIS_HOST=redis`) e `http://localhost:9000` como endpoint público (per `phase-03-videos/TD-05`)
4. Adicionar a `compose.yaml` os serviços `redis` e `minio` (imagem e tag do MinIO fixadas conforme `phase-03-videos/TD-04`, portas 9000/9001, volume nomeado, healthcheck em ambos) e `depends_on` com `condition: service_healthy` no `nestjs-api` (per `phase-03-videos/TD-04`, `phase-03-videos/TD-05`)
5. Instalar `ffmpeg` (que inclui `ffprobe`) em `Dockerfile.dev` via `apt` antes de `USER node` (per `phase-03-videos/TD-07`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `envValidationSchema` | Integration: variáveis novas obrigatórias, defaults e rejeição de valor inválido | `src/config/env.validation.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `docker compose up -d redis minio` deixa os dois serviços `healthy` em `docker compose ps`
- A aplicação sem `STORAGE_BUCKET` falha na inicialização com erro de validação que cita a variável
- Sem as variáveis opcionais, a configuração resolve `VIDEO_MAX_SIZE_BYTES=10737418240`, `VIDEO_PART_SIZE_BYTES=67108864`, `VIDEO_URL_EXPIRATION_SECONDS=3600` e limite de throttle 60 por 60 s
- `ffmpeg -version` e `ffprobe -version` executam dentro do container `nestjs-api`
- `npm run build` conclui sem erros após a instalação das dependências

---

### SI-03.2 — Entidade Video e migration

**Description:** Cria a entidade `Video` e a migration da tabela `videos` conforme o Data Model, base de persistência do rascunho, do status e dos metadados.

**Technical actions:**

1. Criar `src/videos/entities/video.entity.ts` — `Video` com as colunas, o enum `VideoStatus` (`draft`, `processing`, `ready`, `error`; enum Postgres `video_status`), unique em `public_id`, índice em `channel_id` e `ManyToOne` para `Channel` sem cascade (per `phase-03-videos/TD-08`, `phase-03-videos/TD-09`; per `### Data Model → Video`)
2. Criar `src/common/transformers/bigint.transformer.ts` — `ValueTransformer` string ↔ number aplicado a `size_bytes` e `bit_rate` (per `### Data Model → Video`)
3. Adicionar o lado inverso `videos` (`OneToMany`) em `src/channels/entities/channel.entity.ts`
4. Gerar `src/database/migrations/{timestamp}-CreateVideos.ts` com `npm run migration:generate` — cria enum, tabela, FK e índices, com `down` reversível (per `phase-01-configuracao-base/TD-04`)
5. Incluir `DELETE FROM "videos"` antes de `channels` em `cleanAllTables` (`src/test/create-test-data-source.ts`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `Video` | Integration: unique `public_id`, FK `channel_id`, NOT NULL, default `draft`, enum, round-trip de 10 GiB no `bigint` | `src/videos/entities/video.entity.integration-spec.ts` |
| `CreateVideos` | Integration: migration aplica e reverte | `src/database/migrations.integration-spec.ts` |
| `bigintTransformer` | Unit: string ↔ number e `null` | `src/common/transformers/bigint.transformer.spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- Inserir dois vídeos com o mesmo `public_id` falha com violação de unicidade
- Inserir vídeo com `channel_id` inexistente falha com violação de chave estrangeira
- Vídeo salvo sem `status` recebe `draft` e tem `created_at` e `updated_at` preenchidos
- `size_bytes = 10737418240` é gravado e lido de volta como o número `10737418240`
- Um `status` fora de `draft`, `processing`, `ready`, `error` é rejeitado pelo banco
- `npm run migration:run` cria tabela, enum e índices; `npm run migration:revert` remove tudo sem erro

---

### SI-03.3 — StorageModule: cliente S3, multipart e URLs presignadas

**Description:** Encapsula o object storage (MinIO via API S3) num módulo com dois clientes — interno e público — para multipart, verificação de objeto e URLs presignadas, consumido pela API e pelo worker.

**Technical actions:**

1. Criar `src/storage/storage.module.ts` e `src/storage/storage.constants.ts` — providers de dois `S3Client` (`forcePathStyle: true`): um com o endpoint interno e outro com o endpoint público, usado só para assinar, a partir de `storageConfig.KEY` (per `phase-03-videos/TD-04`, `phase-03-videos/TD-05`)
2. Criar `src/storage/storage.service.ts` — operações multipart `createMultipartUpload`, `listParts` (paginado por `PartNumberMarker`), `completeMultipartUpload` (partes ordenadas por `PartNumber` com `ETag`) e `abortMultipartUpload`, além de `headObject` (`ContentLength`), `putObject` e `deleteObject` (per `phase-03-videos/TD-02`)
3. No mesmo serviço, `getPresignedUploadPartUrl` (`UploadPartCommand`), `getPresignedGetUrl` (`GetObjectCommand`, com `ResponseContentDisposition` opcional) assinados pelo cliente público, e `getInternalGetUrl` assinado pelo cliente interno para o `ffprobe`/`ffmpeg` do worker (per `phase-03-videos/TD-05`, `phase-03-videos/TD-07`, `phase-03-videos/TD-10`)
4. Implementar `onModuleInit` com `ensureBucket()` — `HeadBucket` e, se ausente, `CreateBucket` do `STORAGE_BUCKET`, idempotente

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `StorageService` | Integration (MinIO real): ciclo multipart com PUT em URL presignada, `listParts`, complete, `headObject`, abort, `Range` → 206, `Content-Disposition`, host público, `ensureBucket` idempotente | `src/storage/storage.service.integration-spec.ts` |
| `StorageModule` | Unit: compilation test | `src/storage/storage.module.spec.ts` |

**Dependencies:** SI-03.1

**Acceptance criteria:**

- Parte enviada por `PUT` direto na URL presignada aparece em `listParts` com `PartNumber` e `Size` corretos
- Após `completeMultipartUpload`, `headObject` retorna `ContentLength` igual à soma das partes
- `GET` na URL presignada com `Range: bytes=0-99` retorna `206` com `Content-Range`
- URL presignada com nome de download responde com `Content-Disposition: attachment` e o nome informado
- As URLs presignadas usam o host de `STORAGE_PUBLIC_ENDPOINT` e deixam de funcionar após o `expiresIn`
- Após `abortMultipartUpload`, o `uploadId` não aceita mais partes nem `listParts`
- Com o bucket inexistente a inicialização o cria; uma segunda inicialização não falha

---

### SI-03.4.1 — Fundação do upload: exceções, throttler nomeado, DTOs e VideosModule (auto-split from SI-03.4 by /plan-build)

_Auto-split rationale: original SI-03.4 cobriria 4 rotas e passaria dos limites de Technical actions e de arquivos de teste; split por "artifact type" — fundação compartilhada aqui, uma rota por SI em SI-03.4.2 a SI-03.4.5._

**Description:** Entrega o que as rotas de upload compartilham: exceções do Error Catalog, throttler nomeado `videos`, DTOs, geração do `public_id`, verificação de dono e o `VideosModule`.

**Technical actions:**

1. Adicionar em `src/common/exceptions/domain.exception.ts` as exceções `VideoNotFoundException`, `ChannelNotFoundException`, `VideoFileTooLargeException`, `VideoInvalidPartNumberException`, `VideoUploadNotActiveException`, `VideoUploadIncompleteException`, `VideoSizeMismatchException`, `VideoNotReadyException` e `VideoEnqueueFailedException` com os códigos e status do `### Error Catalog` (per `phase-02-auth/TD-07`)
2. Configurar o throttler nomeado: trocar `ThrottlerModule.forRoot` de `AuthModule` por `forRootAsync` com `[{ name: 'default', ttl: 60000, limit: 10 }, { name: 'videos', ttl: VIDEO_THROTTLE_TTL_SECONDS * 1000, limit: VIDEO_THROTTLE_LIMIT }]`; `@SkipThrottle({ videos: true })` em `AuthController` e `@SkipThrottle({ default: true, videos: true })` em `AppController` (per `phase-03-videos/TD-11`, `phase-02-auth/TD-08`)
3. Criar `src/videos/dto/initiate-upload.dto.ts` (`filename`, `contentType` com `@Matches(/^video\//)`, `sizeBytes` `@IsInt() @Min(1)`) e `src/videos/dto/part-urls.dto.ts` (`partNumbers` com `@ArrayMinSize(1)`, `@ArrayUnique()`, `@IsInt({ each: true })`, `@Min(1, { each: true })`) (per `### API Contracts → Validation Rules — Video endpoints`; `phase-02-auth/TD-06`)
4. Criar `src/videos/public-id.util.ts` (`generatePublicId()` = 8 bytes de `node:crypto` em base64url, 11 caracteres) (per `phase-03-videos/TD-08`) e `src/videos/videos.service.ts` com `VideosService` e o método de dono `findOwnedVideo(publicId, userId)` (vídeo → canal → `user_id` igual ao `sub` do JWT; inexistente e de terceiros lançam `VideoNotFoundException`) (per `phase-03-videos/TD-12`; `### Authorization Matrix`)
5. Criar `src/videos/videos.module.ts` (`TypeOrmModule.forFeature([Video, Channel])`, `StorageModule`) e importá-lo em `AppModule`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `generatePublicId` | Unit: 11 caracteres base64url, valores distintos | `src/videos/public-id.util.spec.ts` |
| `VideosService.findOwnedVideo` | Unit: dono, não-dono e inexistente (mock repo) | `src/videos/videos.service.spec.ts` |
| `VideosModule` | Unit: compilation test | `src/videos/videos.module.spec.ts` |
| `ThrottlerModule` (auth) | E2E: limite de 10/60 s das rotas de auth preservado após o throttler `videos` | `test/auth.e2e-spec.ts` |

**Dependencies:** SI-03.2, SI-03.3

**Acceptance criteria:**

- `generatePublicId()` retorna string que casa `^[A-Za-z0-9_-]{11}$`
- `findOwnedVideo` devolve o vídeo ao dono e lança `VIDEO_NOT_FOUND` tanto para vídeo de outro usuário quanto para `publicId` inexistente
- A 11ª requisição às rotas de auth em 60 s continua retornando `429` e `GET /` não é limitado
- A aplicação inicializa com `VideosModule` sem erro de injeção de dependência

---

### SI-03.4.2 — Endpoint POST /videos: iniciar upload com rascunho automático (auto-split from SI-03.4 by /plan-build)

**Route:** POST /videos
**Test Specs:** see `nestjs-project/specs/videos-initiate-upload.plan.md`
**Authorization:** Authenticated (JWT obrigatório; o vídeo nasce no canal do próprio usuário)

_Auto-split rationale: ver SI-03.4.1 — uma rota por SI._

**Description:** Pré-cadastra o vídeo como `draft`, abre o multipart no storage e devolve o plano de upload (`publicId`, `partSize`, `totalParts`).

**Technical actions:**

1. Extrair `isPgUniqueViolationOnColumn` de `src/channels/channels.service.ts` para `src/common/database/pg-errors.util.ts` e reutilizá-lo em `ChannelsService` e em `VideosService` (sem duplicar a regra de violação de unicidade)
2. Implementar `VideosService.initiateUpload(userId, dto)` — resolve o canal por `channels.user_id` (`CHANNEL_NOT_FOUND`), valida `sizeBytes <= VIDEO_MAX_SIZE_BYTES` (`VIDEO_FILE_TOO_LARGE`), gera `id` com `randomUUID()` para derivar `storage_key = videos/{id}/original`, define `title` como o nome do arquivo sem extensão e persiste o `draft` com até 5 tentativas de `public_id` em violação de unicidade (mesmo formato de `ChannelsService.createChannel`) (per `phase-03-videos/TD-08`, `phase-03-videos/TD-09`)
3. No mesmo método, abrir o multipart (`StorageService.createMultipartUpload`), gravar `upload_id` e devolver `{ publicId, status, partSize, totalParts }` com `totalParts = ceil(sizeBytes / partSize)`; se a abertura do multipart falhar, remover o rascunho e propagar o erro (per `phase-03-videos/TD-02`)
4. Criar `src/videos/videos.controller.ts` — `@Controller('videos')`, `@ApiTags('videos')`, `@ApiBearerAuth()`, `@SkipThrottle({ default: true })` e `@Post()` com `@CurrentUser()` e `@HttpCode(201)`, documentando 201/400/401/404/413/429 com `ApiErrorEnvelope` como em `AuthController`; registrar no `VideosModule` (per `phase-03-videos/TD-11`, `phase-03-videos/TD-12`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.initiateUpload` | Unit: canal ausente, arquivo acima do limite, `totalParts` nas bordas (`partSize`, `partSize + 1`, 10 GiB = 160), colisão de `public_id` (retry e esgotamento), compensação quando o multipart falha (mock repo/storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.initiateUpload` | Integration: `draft` persistido com `storage_key` e `upload_id`, multipart existente no MinIO real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.4.1

**Acceptance criteria:**

- `POST /videos` com `{ "filename": "aula.mp4", "contentType": "video/mp4", "sizeBytes": 150000000 }` retorna `201` com `publicId` de 11 caracteres, `status: "draft"`, `partSize: 67108864` e `totalParts: 3`
- A linha criada fica `draft` no canal do usuário, com `title: "aula"`, `storage_key: "videos/{id}/original"` e `upload_id` preenchido
- `sizeBytes: 10737418241` retorna `413` com `errorCode: "VIDEO_FILE_TOO_LARGE"`; `sizeBytes: 10737418240` retorna `201` com `totalParts: 160`
- `contentType: "image/png"`, `sizeBytes: 0` ou propriedade desconhecida no corpo retornam `400` com `errorCode: "VALIDATION_ERROR"`
- Sem token retorna `401`; usuário sem canal retorna `404` com `errorCode: "CHANNEL_NOT_FOUND"`
- Falha ao abrir o multipart no storage não deixa vídeo `draft` órfão no banco
- A 61ª requisição às rotas `/videos` dentro de 60 s retorna `429`

---

### SI-03.4.3 — Endpoint GET /videos/:publicId/upload: estado do upload para retomada (auto-split from SI-03.4 by /plan-build)

**Route:** GET /videos/:publicId/upload
**Test Specs:** see `nestjs-project/specs/videos-upload-state.plan.md`
**Authorization:** Owner (não-dono recebe 404 `VIDEO_NOT_FOUND`)

_Auto-split rationale: ver SI-03.4.1 — uma rota por SI._

**Description:** Informa quais partes já estão no storage para o cliente retomar um upload interrompido enviando só o que falta.

**Technical actions:**

1. Implementar `VideosService.getUploadState(userId, publicId)` — `findOwnedVideo`, exige `status = draft` (`VIDEO_UPLOAD_NOT_ACTIVE`), lista as partes via `StorageService.listParts` (ledger do próprio storage) e devolve `{ publicId, status, partSize, totalParts, uploadedParts }` em ordem crescente de `partNumber` (per `phase-03-videos/TD-02`)
2. Adicionar `@Get(':publicId/upload')` em `VideosController` com documentação Swagger de 200/401/404/409/429

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.getUploadState` | Unit: não-dono, vídeo fora de `draft`, ordenação das partes (mock storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.getUploadState` | Integration: partes reais enviadas por URL presignada aparecem no estado | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.4.2

**Acceptance criteria:**

- `GET /videos/:publicId/upload` sem partes enviadas retorna `200` com `uploadedParts: []` e `status: "draft"`
- Após enviar a parte 1 por URL presignada, retorna `200` com `uploadedParts: [{ "partNumber": 1, "size": <bytes enviados> }]`
- Vídeo de outro usuário ou `publicId` inexistente retorna `404` com `errorCode: "VIDEO_NOT_FOUND"`
- Vídeo fora de `draft` retorna `409` com `errorCode: "VIDEO_UPLOAD_NOT_ACTIVE"`
- Sem token retorna `401`

---

### SI-03.4.4 — Endpoint POST /videos/:publicId/upload/part-urls: URLs presignadas das partes (auto-split from SI-03.4 by /plan-build)

**Route:** POST /videos/:publicId/upload/part-urls
**Test Specs:** see `nestjs-project/specs/videos-part-urls.plan.md`
**Authorization:** Owner (não-dono recebe 404 `VIDEO_NOT_FOUND`)

_Auto-split rationale: ver SI-03.4.1 — uma rota por SI._

**Description:** Assina URLs `PUT` para as partes pedidas, permitindo ao cliente enviar os bytes direto ao storage sem passar pela API.

**Technical actions:**

1. Implementar `VideosService.createPartUrls(userId, publicId, dto)` — `findOwnedVideo`, exige `draft` (`VIDEO_UPLOAD_NOT_ACTIVE`), rejeita número de parte maior que `totalParts` (`VIDEO_INVALID_PART_NUMBER`), assina cada parte com `StorageService.getPresignedUploadPartUrl` (endpoint público, per `phase-03-videos/TD-05`) e devolve `{ urls, expiresAt }` com `expiresAt = agora + VIDEO_URL_EXPIRATION_SECONDS` (per `phase-03-videos/TD-02`)
2. Adicionar `@Post(':publicId/upload/part-urls')` com `@HttpCode(200)` em `VideosController`, com Swagger de 200/400/401/404/409/429

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.createPartUrls` | Unit: parte acima de `totalParts`, vídeo fora de `draft`, cálculo de `expiresAt` (mock storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.createPartUrls` | Integration: `PUT` de bytes na URL devolvida grava a parte no MinIO real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.4.2

**Acceptance criteria:**

- `POST` com `{ "partNumbers": [1, 2] }` retorna `200` com `urls` de 2 itens e `expiresAt` em ISO 8601 cerca de 3600 s à frente
- `PUT` dos bytes de uma parte na URL retornada responde `200` direto do storage e a parte passa a constar em `GET /videos/:publicId/upload`
- `partNumbers` com valor maior que `totalParts` retorna `400` com `errorCode: "VIDEO_INVALID_PART_NUMBER"`
- `partNumbers` vazio, com `0` ou com duplicatas retorna `400` com `errorCode: "VALIDATION_ERROR"`
- Vídeo fora de `draft` retorna `409` com `errorCode: "VIDEO_UPLOAD_NOT_ACTIVE"`; de outro usuário retorna `404`; sem token retorna `401`

---

### SI-03.4.5 — Endpoint DELETE /videos/:publicId/upload: abortar upload (auto-split from SI-03.4 by /plan-build)

**Route:** DELETE /videos/:publicId/upload
**Test Specs:** see `nestjs-project/specs/videos-abort-upload.plan.md`
**Authorization:** Owner (não-dono recebe 404 `VIDEO_NOT_FOUND`)

_Auto-split rationale: ver SI-03.4.1 — uma rota por SI._

**Description:** Aborta o multipart descartando as partes e remove o rascunho; é o único caminho de limpeza da Fase 03 (expiração automática de uploads abandonados está adiada).

**Technical actions:**

1. Implementar `VideosService.abortUpload(userId, publicId)` — `findOwnedVideo`, exige `draft` (`VIDEO_UPLOAD_NOT_ACTIVE`), chama `StorageService.abortMultipartUpload` (tratando `NoSuchUpload` como já abortado) e só então remove a linha de `videos` (per `phase-03-videos/TD-02`, `phase-03-videos/TD-09`)
2. Adicionar `@Delete(':publicId/upload')` com `@HttpCode(204)` em `VideosController`, com Swagger de 204/401/404/409/429

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.abortUpload` | Unit: fora de `draft`, não-dono, upload já abortado no storage (mock storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.abortUpload` | Integration: linha removida e multipart inexistente no MinIO real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.4.2

**Acceptance criteria:**

- `DELETE /videos/:publicId/upload` do dono retorna `204` sem corpo
- Depois do `DELETE`, `GET /videos/:publicId/upload` do mesmo vídeo retorna `404` com `errorCode: "VIDEO_NOT_FOUND"` e o `uploadId` não aceita mais partes
- Vídeo fora de `draft` retorna `409` com `errorCode: "VIDEO_UPLOAD_NOT_ACTIVE"` e permanece inalterado
- Vídeo de outro usuário retorna `404` e permanece inalterado; sem token retorna `401`

---

### SI-03.5 — Endpoint POST /videos/:publicId/upload/complete: concluir upload e enfileirar processamento

**Route:** POST /videos/:publicId/upload/complete
**Test Specs:** see `nestjs-project/specs/videos-complete-upload.plan.md`
**Authorization:** Owner (não-dono recebe 404 `VIDEO_NOT_FOUND`)

**Description:** Conclui o multipart no storage, confere o tamanho, publica o job `process-video` na fila e move o vídeo para `processing`, de forma idempotente e retentável.

**Technical actions:**

1. Criar `src/queue/queue.module.ts` (`QueueModule`) com `BullModule.forRootAsync` (`connection` a partir de `redisConfig`) e `BullModule.registerQueue` da fila `video-processing` com `defaultJobOptions` `{ attempts: 3, backoff: { type: 'exponential', delay: 5000 } }`, exportando `BullModule`; constantes `VIDEO_PROCESSING_QUEUE` e `PROCESS_VIDEO_JOB` em `src/videos/video-processing.constants.ts`; importar o módulo em `VideosModule` e `AppModule` (per `phase-03-videos/TD-01`, `phase-03-videos/TD-09`)
2. Implementar `VideosService.completeUpload(userId, publicId)` — `findOwnedVideo`, exige `draft`, lista as partes e lança `VIDEO_UPLOAD_INCOMPLETE` se não cobrirem `1..totalParts` ou se a soma divergir de `size_bytes`; chama `completeMultipartUpload`; se o `uploadId` já tiver sido concluído numa tentativa anterior (`NoSuchUpload`), segue com o objeto existente (per `phase-03-videos/TD-02`, `phase-03-videos/TD-03`)
3. Verificar o objeto com `headObject`: se `ContentLength` diferir de `size_bytes`, mover o vídeo para `error` com `error_reason = SIZE_MISMATCH` e lançar `VIDEO_SIZE_MISMATCH` (per `phase-03-videos/TD-02`; `### Error Catalog`)
4. Publicar o job `process-video` com payload `{ videoId }` e `jobId` estável `process-video:{videoId}`; só depois do enqueue atualizar a linha para `processing` e limpar `upload_id`; falha de publicação lança `VIDEO_ENQUEUE_FAILED` e mantém o vídeo em `draft` para nova tentativa (per `phase-03-videos/TD-03`, `phase-03-videos/TD-09`; `### Events/Messages → video-processing / process-video`)
5. Adicionar `@Post(':publicId/upload/complete')` com `@HttpCode(202)` em `VideosController`, com Swagger de 202/401/404/409/422/429/503

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.completeUpload` | Unit: partes faltantes, divergência de soma, `SIZE_MISMATCH`, falha de enqueue mantém `draft`, retomada após `NoSuchUpload`, `jobId` estável (mock storage/queue) | `src/videos/videos.service.spec.ts` |
| `VideosService.completeUpload` | Integration: MinIO, PostgreSQL e Redis reais — job publicado com payload e `jobId`, vídeo em `processing`, reenvio sem job duplicado | `src/videos/videos.service.integration-spec.ts` |
| `QueueModule` | Unit: compilation test | `src/queue/queue.module.spec.ts` |

**Dependencies:** SI-03.4.2, SI-03.4.3

**Acceptance criteria:**

- `POST /videos/:publicId/upload/complete` com todas as partes enviadas retorna `202` com `{ "publicId": "...", "status": "processing" }`; a linha fica `processing` com `upload_id` nulo e existe um job `process-video` com `{ "videoId": "<uuid>" }` e `jobId` `process-video:{videoId}`
- Com partes faltando retorna `409` com `errorCode: "VIDEO_UPLOAD_INCOMPLETE"` e o vídeo continua `draft`
- Com tamanho do objeto diferente de `size_bytes` retorna `422` com `errorCode: "VIDEO_SIZE_MISMATCH"` e o vídeo passa a `error` com `error_reason: "SIZE_MISMATCH"`
- Com a fila indisponível retorna `503` com `errorCode: "VIDEO_ENQUEUE_FAILED"`, o vídeo continua `draft`, e repetir a chamada com a fila restabelecida retorna `202`
- Nova chamada após o sucesso retorna `409` com `errorCode: "VIDEO_UPLOAD_NOT_ACTIVE"` e não cria um segundo job
- Vídeo de outro usuário retorna `404`; sem token retorna `401`

---

### SI-03.6.1 — Mídia: extração de metadados com ffprobe e geração de thumbnail (auto-split from SI-03.6 by /plan-build)

_Auto-split rationale: original SI-03.6 teria 8 Technical actions; split por "infrastructure vs behavior" — ferramentas de mídia isoladas aqui, processor e topologia do worker em SI-03.6.2._

**Description:** Encapsula `ffprobe` e `ffmpeg` em serviços testáveis que leem o vídeo por URL, sem copiar o arquivo inteiro, e classificam falhas pelos motivos do Error Catalog.

**Technical actions:**

1. Criar `src/media/media-processing.error.ts` (`MediaProcessingError` com `reason`: `MEDIA_PROBE_FAILED`, `NO_VIDEO_STREAM` ou `THUMBNAIL_FAILED`) e `src/media/media-probe.service.ts` — `probe(url)` executa `ffprobe -v error -print_format json -show_format -show_streams` via `execFile` (argumentos em array, sem shell, com timeout) e devolve `{ durationSeconds, width, height, videoCodec, audioCodec | null, bitRate }`; saída não-zero ou não parseável → `MEDIA_PROBE_FAILED`, sem stream de vídeo → `NO_VIDEO_STREAM` (per `phase-03-videos/TD-07`; `### Error Catalog → Worker failure reasons`)
2. Criar `src/media/thumbnail.service.ts` — `generate(url, durationSeconds)` extrai um frame JPEG com `ffmpeg` em `min(5, duração / 2)` segundos (cai para o meio em vídeos curtos), redimensionado para no máximo 640 px de largura, usando arquivo temporário removido ao final; falha → `THUMBNAIL_FAILED` (per `phase-03-videos/TD-07`)
3. Criar `src/media/media.module.ts` exportando os dois serviços
4. Criar `src/test/media-fixtures.ts` — gera com `ffmpeg` (`lavfi`) um MP4 curto com e sem áudio, um arquivo só de áudio e um arquivo não-mídia para os testes

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `MediaProbeService` | Integration (ffprobe real): metadados de MP4 com e sem áudio, `MEDIA_PROBE_FAILED`, `NO_VIDEO_STREAM` | `src/media/media-probe.service.integration-spec.ts` |
| `ThumbnailService` | Integration (ffmpeg real): JPEG válido, vídeo de 1 s, arquivo corrompido → `THUMBNAIL_FAILED` | `src/media/thumbnail.service.integration-spec.ts` |
| `MediaModule` | Unit: compilation test | `src/media/media.module.spec.ts` |

**Dependencies:** SI-03.1

**Acceptance criteria:**

- `probe` de um MP4 de 3 s, 320x240 com áudio retorna `durationSeconds` próximo de 3, `width: 320`, `height: 240`, `videoCodec: "h264"` e `audioCodec` preenchido
- `probe` de um vídeo sem trilha de áudio retorna `audioCodec: null`
- `probe` de um arquivo não-mídia lança `MediaProcessingError` com `reason: "MEDIA_PROBE_FAILED"`; de um arquivo só de áudio, com `reason: "NO_VIDEO_STREAM"`
- `generate` para um vídeo de 3 s devolve um JPEG (bytes iniciais `FF D8 FF`) com largura de no máximo 640 px
- `generate` para um vídeo de 1 s também devolve um JPEG
- `generate` sobre arquivo corrompido lança `MediaProcessingError` com `reason: "THUMBNAIL_FAILED"` e não deixa arquivo temporário

---

### SI-03.6.2 — Worker: VideoProcessor, entrypoint separado e serviço Compose (auto-split from SI-03.6 by /plan-build)

_Auto-split rationale: ver SI-03.6.1 — behavior e topologia do worker separados das ferramentas de mídia._

**Description:** Consome a fila `video-processing` num processo separado do API, extrai metadados, gera o thumbnail e conclui o vídeo (`ready`) ou o marca `error` após esgotar as tentativas.

**Technical actions:**

1. Criar `src/videos/video.processor.ts` — `@Processor(VIDEO_PROCESSING_QUEUE)` estendendo `WorkerHost`; `process(job)` carrega o vídeo por `job.data.videoId`, é no-op para `ready`/`error`, lança erro retentável para `draft` (o job pode chegar antes da transição de `complete`) e, para `processing`, usa `StorageService.getInternalGetUrl`, `MediaProbeService.probe` e `ThumbnailService.generate`, envia o thumbnail para `videos/{id}/thumbnail.jpg` e grava metadados, `thumbnail_key` e `status = ready` de forma determinística (per `phase-03-videos/TD-06`, `phase-03-videos/TD-07`, `phase-03-videos/TD-09`)
2. No mesmo processor, converter falhas em `MediaProcessingError` (leitura do storage/probe → `MEDIA_PROBE_FAILED`, envio do thumbnail → `THUMBNAIL_FAILED`) e tratar `@OnWorkerEvent('failed')`: na última tentativa (`attemptsMade >= opts.attempts`) gravar `status = error` e `error_reason`; nas anteriores não alterar a linha (per `phase-03-videos/TD-09`)
3. Extrair o `TypeOrmModule.forRootAsync` do `AppModule` para `src/database/database.module.ts` e a configuração do `ConfigModule` (`load` + `envValidationSchema`) para um módulo/constante compartilhado em `src/config/`, reutilizados por `AppModule` e `WorkerModule` sem duplicar configuração (per `phase-01-configuracao-base/TD-03`, `phase-01-configuracao-base/TD-04`)
4. Criar `src/worker.module.ts` (config, banco, `QueueModule`, `StorageModule`, `MediaModule`, `VideoProcessor` e `Repository<Video>`) e `src/worker.ts` com `NestFactory.createApplicationContext(WorkerModule)` e `enableShutdownHooks()`; o `AppModule` não registra o processor, portanto a API não consome a fila (per `phase-03-videos/TD-06`)
5. Adicionar o script `start:worker` (`nest start --entryFile worker`) em `package.json` e o serviço `worker` em `compose.yaml` — mesma imagem e volume do `nestjs-api`, `command: npm run start:worker`, mesmas variáveis de ambiente e `depends_on` de `db`, `redis` e `minio` com `service_healthy` (per `phase-03-videos/TD-06`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoProcessor` | Unit: no-op em `ready`, erro retentável em `draft`, sucesso grava metadados, falha na última tentativa grava `error` e a anterior não (mock probe/thumbnail/storage/repo) | `src/videos/video.processor.spec.ts` |
| `VideoProcessor` | Integration (PostgreSQL, MinIO e ffmpeg reais): MP4 enviado ao storage vira `ready` com metadados e thumbnail; reprocessar mantém o estado | `src/videos/video.processor.integration-spec.ts` |
| `WorkerModule` | Unit: compilation test | `src/worker.module.spec.ts` |

**Dependencies:** SI-03.5, SI-03.6.1

**Acceptance criteria:**

- Um job `process-video` de vídeo `processing` com MP4 válido no storage deixa o vídeo `ready` com `duration_seconds`, `width`, `height`, `video_codec`, `audio_codec` e `bit_rate` preenchidos e `thumbnail_key = videos/{id}/thumbnail.jpg` apontando para um objeto existente
- Processar o mesmo job duas vezes mantém o mesmo estado final e não duplica nem corrompe o thumbnail
- Arquivo que não é mídia, após a 3ª tentativa, deixa o vídeo `error` com `error_reason: "MEDIA_PROBE_FAILED"`; arquivo sem stream de vídeo, com `"NO_VIDEO_STREAM"`; falha ao enviar o thumbnail, com `"THUMBNAIL_FAILED"`; antes da 3ª tentativa o vídeo continua `processing`
- Job que chega com o vídeo ainda `draft` falha a tentativa sem alterar a linha e é reprocessado com sucesso após o vídeo virar `processing`
- `docker compose up worker` inicia um processo próprio que consome a fila, e o processo da API não registra consumidor
- O worker encerra limpo em `SIGTERM`, fechando as conexões de Redis e PostgreSQL

---

### SI-03.7.1 — Endpoint GET /videos/:publicId: metadados e status (auto-split from SI-03.7 by /plan-build)

**Route:** GET /videos/:publicId
**Test Specs:** see `nestjs-project/specs/videos-get.plan.md`
**Authorization:** Owner (não-dono recebe 404 `VIDEO_NOT_FOUND`)

_Auto-split rationale: original SI-03.7 teria 3 rotas e passaria do limite de arquivos de teste; split por "artifact type" — uma rota por SI._

**Description:** Devolve metadados e status do vídeo (o cliente consulta enquanto `processing`), com URL presignada do thumbnail quando existir.

**Technical actions:**

1. Criar `src/videos/dto/video-response.dto.ts` — `VideoResponseDto` com os campos do `GET /videos/:publicId` em `camelCase` e o mapper `Video → VideoResponseDto` (`sizeBytes` e `bitRate` como número, campos do worker `null` até existirem)
2. Implementar `VideosService.getVideo(userId, publicId)` — `findOwnedVideo` e, se `thumbnail_key` estiver definido, `thumbnail: { url, expiresAt }` com `getPresignedGetUrl` e `VIDEO_URL_EXPIRATION_SECONDS`; caso contrário `thumbnail: null` (per `phase-03-videos/TD-07`, `phase-03-videos/TD-10`)
3. Adicionar `@Get(':publicId')` em `VideosController`, com Swagger de 200/401/404/429

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.getVideo` | Unit: mapeamento de `draft` e de `ready`, `thumbnail` nulo até existir, não-dono (mock repo/storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.getVideo` | Integration: a URL presignada do thumbnail devolvida é baixável no MinIO real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.4.2

**Acceptance criteria:**

- `GET /videos/:publicId` de um vídeo `draft` retorna `200` com `status: "draft"`, `durationSeconds: null`, `thumbnail: null` e `sizeBytes` numérico
- De um vídeo `ready` retorna `durationSeconds`, `width`, `height`, `videoCodec`, `audioCodec`, `bitRate` e `thumbnail.url` cujo `GET` responde `200` com `image/jpeg`, mais `thumbnail.expiresAt` cerca de 3600 s à frente
- De um vídeo `error` retorna `errorReason` preenchido
- Vídeo de outro usuário e `publicId` inexistente retornam `404` com o mesmo corpo `VIDEO_NOT_FOUND`; sem token retorna `401`

---

### SI-03.7.2 — Endpoint GET /videos/:publicId/stream: URL de reprodução (auto-split from SI-03.7 by /plan-build)

**Route:** GET /videos/:publicId/stream
**Test Specs:** see `nestjs-project/specs/videos-stream.plan.md`
**Authorization:** Owner (não-dono recebe 404 `VIDEO_NOT_FOUND`)

_Auto-split rationale: ver SI-03.7.1 — uma rota por SI._

**Description:** Devolve uma URL presignada de leitura para reprodução; o storage serve os bytes com suporte a `Range`, sem a API no caminho dos dados.

**Technical actions:**

1. Criar `src/videos/dto/signed-url-response.dto.ts` — `SignedUrlResponseDto` com `url` e `expiresAt`, reutilizado por stream e download
2. Implementar `VideosService.getStreamUrl(userId, publicId)` — `findOwnedVideo`, exige `status = ready` (`VIDEO_NOT_READY`) e devolve `getPresignedGetUrl(storage_key)` assinado com o endpoint público e `expiresAt` conforme `VIDEO_URL_EXPIRATION_SECONDS` (per `phase-03-videos/TD-10`, `phase-03-videos/TD-12`)
3. Adicionar `@Get(':publicId/stream')` com `@HttpCode(200)` em `VideosController` (resposta JSON, sem redirect), com Swagger de 200/401/404/409/429

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.getStreamUrl` | Unit: `draft`, `processing` e `error` → `VIDEO_NOT_READY`, não-dono (mock repo/storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.getStreamUrl` | Integration: requisições `Range` reais na URL devolvida contra o MinIO | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.4.2

**Acceptance criteria:**

- `GET /videos/:publicId/stream` de um vídeo `ready` retorna `200` com JSON `{ url, expiresAt }` (sem redirect `3xx`)
- `GET` na `url` com `Range: bytes=0-1023` retorna `206` com `Content-Range` e 1024 bytes
- Vídeo `draft`, `processing` ou `error` retorna `409` com `errorCode: "VIDEO_NOT_READY"`
- Vídeo de outro usuário retorna `404` com `errorCode: "VIDEO_NOT_FOUND"`; sem token retorna `401`

---

### SI-03.7.3 — Endpoint GET /videos/:publicId/download: URL de download (auto-split from SI-03.7 by /plan-build)

**Route:** GET /videos/:publicId/download
**Test Specs:** see `nestjs-project/specs/videos-download.plan.md`
**Authorization:** Owner (não-dono recebe 404 `VIDEO_NOT_FOUND`)

_Auto-split rationale: ver SI-03.7.1 — uma rota por SI._

**Description:** Devolve uma URL presignada cuja resposta força `Content-Disposition: attachment` com o nome original do arquivo.

**Technical actions:**

1. Criar `src/videos/content-disposition.util.ts` — `buildAttachmentDisposition(filename)` gerando `attachment; filename="<fallback ASCII>"; filename*=UTF-8''<nome codificado>`, removendo aspas e caracteres de controle (per `phase-03-videos/TD-10`)
2. Implementar `VideosService.getDownloadUrl(userId, publicId)` — mesmas regras de `getStreamUrl` (dono, `ready`, `VIDEO_NOT_READY`), assinando com `ResponseContentDisposition` de `original_filename` (per `phase-03-videos/TD-10`, `phase-03-videos/TD-12`)
3. Adicionar `@Get(':publicId/download')` com `@HttpCode(200)` em `VideosController`, reutilizando `SignedUrlResponseDto`, com Swagger de 200/401/404/409/429

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `buildAttachmentDisposition` | Unit: nome ASCII, acentos, aspas e controle | `src/videos/content-disposition.util.spec.ts` |
| `VideosService.getDownloadUrl` | Integration: a URL devolvida responde com `Content-Disposition` e o conteúdo íntegro no MinIO real | `src/videos/videos.service.integration-spec.ts` |
| `VideosService.getDownloadUrl` | Unit: `VIDEO_NOT_READY` e não-dono (mock repo/storage) | `src/videos/videos.service.spec.ts` |

**Dependencies:** SI-03.7.2

**Acceptance criteria:**

- `GET /videos/:publicId/download` de um vídeo `ready` retorna `200` com `{ url, expiresAt }` e o `GET` na `url` responde com `Content-Disposition: attachment` contendo o `original_filename`
- Um nome de arquivo com acento ou aspas gera cabeçalho válido, sem quebrar a resposta
- Os bytes baixados pela `url` têm o tamanho de `size_bytes`
- Vídeo fora de `ready` retorna `409` com `errorCode: "VIDEO_NOT_READY"`; de outro usuário retorna `404`; sem token retorna `401`

---

### SI-03.8 — Fluxo ponta a ponta, OpenAPI e documentação

**Description:** Prova o pipeline completo (upload → processamento → streaming/download) com infraestrutura real e atualiza o contrato OpenAPI, o `api.http` e o README no mesmo commit, conforme o checkpoint de documentação.

**Technical actions:**

1. Criar `test/videos-pipeline.e2e-spec.ts` — sobe `AppModule` e `WorkerModule` no mesmo processo de teste, com PostgreSQL, Redis, MinIO e ffmpeg reais, e percorre o fluxo `POST /videos` → partes por URL presignada → `complete` → polling de `GET /videos/:publicId` até `ready` → `stream` com `Range` → `download` (per `phase-03-videos/TD-02`, `phase-03-videos/TD-06`, `phase-03-videos/TD-10`)
2. Regenerar `openapi.json` com `npm run openapi:export` para incluir as rotas `/videos` e seus schemas de erro
3. Acrescentar a `api.http` as requisições do fluxo (iniciar, estado, URLs das partes, `PUT` de parte, `complete`, consulta, `stream`, `download`, abortar)
4. Atualizar `nestjs-project/README.md` com os serviços novos do Compose (`redis`, `minio`, `worker`), as variáveis de ambiente de `storage`, `redis` e `videos`, o fluxo de upload em partes, as regras de acesso da fase (somente o dono) e as limitações conhecidas (sem limpeza automática de uploads abandonados; URLs presignadas expiram em 1 h)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Pipeline de vídeos | E2E: upload em partes → `ready` com thumbnail → `Range` 206 → download com `Content-Disposition` | `test/videos-pipeline.e2e-spec.ts` |
| `openapi.json` | Integration: exportação reproduz o contrato com as rotas de vídeos | `src/openapi-export.integration-spec.ts` |

**Dependencies:** SI-03.6.2, SI-03.7.3, SI-03.4.5

**Acceptance criteria:**

- Um vídeo MP4 enviado em mais de uma parte chega a `ready` com metadados e `thumbnail.url` válida, sem intervenção manual, com o `worker` consumindo a fila
- A `url` de `stream` aceita `Range: bytes=0-1023` e responde `206`; a de `download` responde com `Content-Disposition: attachment`
- `openapi.json` lista `/videos`, `/videos/{publicId}`, `/videos/{publicId}/upload`, `/videos/{publicId}/upload/part-urls`, `/videos/{publicId}/upload/complete`, `/videos/{publicId}/stream` e `/videos/{publicId}/download`; uma segunda execução de `npm run openapi:export` não gera diferença
- O README descreve como subir `redis`, `minio` e `worker` com `docker compose` e lista todas as variáveis `STORAGE_*`, `REDIS_*` e `VIDEO_*`
- As requisições de `api.http` cobrem as oito rotas de vídeo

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

## Dependency Map

```
SI-03.1 (root — dependências, config, Compose)
├── SI-03.3 — depends on SI-03.1 (storage precisa de config, MinIO e SDK)
│   └── SI-03.4.1 — depends on SI-03.2 + SI-03.3 (service usa Video e StorageService)
│       └── SI-03.4.2 — depends on SI-03.4.1 (controller e service de upload)
│           ├── SI-03.4.3 — depends on SI-03.4.2
│           │   └── SI-03.5 — depends on SI-03.4.2 + SI-03.4.3 (listParts e fila)
│           │       └── SI-03.6.2 — depends on SI-03.5 + SI-03.6.1 (processor consome o job)
│           ├── SI-03.4.4 — depends on SI-03.4.2
│           ├── SI-03.4.5 — depends on SI-03.4.2
│           ├── SI-03.7.1 — depends on SI-03.4.2
│           └── SI-03.7.2 — depends on SI-03.4.2
│               └── SI-03.7.3 — depends on SI-03.7.2 (reusa SignedUrlResponseDto)
└── SI-03.6.1 — depends on SI-03.1 (ffmpeg na imagem)
SI-03.2 (root, independente — entidade e migration)
SI-03.8 — depends on SI-03.6.2 + SI-03.7.3 + SI-03.4.5 (fluxo completo e documentação)
```

Ordem linear sugerida: SI-03.1 → SI-03.2, SI-03.3, SI-03.6.1 (paralelos) → SI-03.4.1 → SI-03.4.2 → SI-03.4.3, SI-03.4.4, SI-03.4.5, SI-03.7.1, SI-03.7.2 (paralelos) → SI-03.5 → SI-03.6.2, SI-03.7.3 → SI-03.8

---

## Deliverables

- [ ] SI-03.1 — Infra: dependências, configuração e Docker Compose (Redis e MinIO)
- [ ] SI-03.2 — Entidade Video e migration
- [ ] SI-03.3 — StorageModule: cliente S3, multipart e URLs presignadas
- [ ] SI-03.4.1 — Fundação do upload: exceções, throttler nomeado, DTOs e VideosModule
- [ ] SI-03.4.2 — Endpoint POST /videos: iniciar upload com rascunho automático
- [ ] SI-03.4.3 — Endpoint GET /videos/:publicId/upload: estado do upload para retomada
- [ ] SI-03.4.4 — Endpoint POST /videos/:publicId/upload/part-urls: URLs presignadas das partes
- [ ] SI-03.4.5 — Endpoint DELETE /videos/:publicId/upload: abortar upload
- [ ] SI-03.5 — Endpoint POST /videos/:publicId/upload/complete: concluir upload e enfileirar processamento
- [ ] SI-03.6.1 — Mídia: extração de metadados com ffprobe e geração de thumbnail
- [ ] SI-03.6.2 — Worker: VideoProcessor, entrypoint separado e serviço Compose
- [ ] SI-03.7.1 — Endpoint GET /videos/:publicId: metadados e status
- [ ] SI-03.7.2 — Endpoint GET /videos/:publicId/stream: URL de reprodução
- [ ] SI-03.7.3 — Endpoint GET /videos/:publicId/download: URL de download
- [ ] SI-03.8 — Fluxo ponta a ponta, OpenAPI e documentação

**Full test suites:**

- [ ] Testes unitários e de integração passam (`cd nestjs-project && npm test` e `npm run test:integration`)
- [ ] Testes E2E passam (`cd nestjs-project && npm run test:e2e`)
- [ ] Compilação sem erros (`cd nestjs-project && npx tsc --noEmit`)
- [ ] Lint sem erros (`cd nestjs-project && npm run lint`)
- [ ] Projeto compila (`cd nestjs-project && npm run build`)
