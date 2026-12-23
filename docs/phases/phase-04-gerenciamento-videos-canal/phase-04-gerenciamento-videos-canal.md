---
kind: phase
name: phase-04-gerenciamento-videos-canal
test_specs_aware: true
sources_mtime:
  docs/phases/phase-04-gerenciamento-videos-canal/context.md: "2026-12-21T15:47:22-03:00"
  docs/phases/phase-04-gerenciamento-videos-canal/library-refs.md: "2026-12-21T15:47:09-03:00"
  docs/decisions/technical-decisions-phase-04-gerenciamento-videos-canal.md: "2026-12-21T15:46:22-03:00"
---

# Phase 04 — Gerenciamento de Vídeos e Canal

## Objective

Deliver the backend for video and channel management — seeded categories, owner-only editing of title, description, category, visibility and custom thumbnail, an explicit draft → publish flow, a paginated channel panel with status and engagement counters, channel editing (nickname, name, description) and an anonymous public channel page with its list of published videos — on the existing NestJS, PostgreSQL and MinIO infrastructure (`next-frontend/` is out of scope).

---

## Step Implementations

### SI-04.1 — Infra: dependência de tipos, constantes e paginação compartilhada

**Description:** Instala `@types/multer` e cria as constantes de thumbnail e descrição e o contrato de paginação offset reutilizados pelo painel e pela página pública — base compartilhada das SIs seguintes.

**Technical actions:**

1. Instalar `@types/multer` como devDependency em `nestjs-project/package.json` na versão do cache `library-refs.md`; `multer` 2.1.1 já está no lockfile via `@nestjs/platform-express` e nenhum outro pacote novo é necessário (per `phase-04-gerenciamento-videos-canal/TD-03`)
2. Criar `src/videos/videos.constants.ts` — `THUMBNAIL_MAX_BYTES = 2_097_152`, `THUMBNAIL_EXTENSIONS` (`image/jpeg` → `jpg`, `image/png` → `png`, `image/webp` → `webp`), `VIDEO_TITLE_MAX_LENGTH = 255` e `VIDEO_DESCRIPTION_MAX_LENGTH = 5000` (a constante `THUMBNAIL_FILE_TYPE`, prevista originalmente, foi removida no SI-04.9; ver a nota de desvio ali) (per `phase-04-gerenciamento-videos-canal/TD-03`; `### API Contracts → Validation Rules — Phase 04 endpoints`)
3. Criar `src/common/pagination/pagination-query.dto.ts` — `PaginationQueryDto` com `page` (`@Type(() => Number) @IsInt() @Min(1)`, padrão 1) e `pageSize` (`@IsInt() @Min(1) @Max(50)`, padrão 20) (per `phase-04-gerenciamento-videos-canal/TD-06`)
4. Criar `src/common/pagination/pagination.util.ts` — tipo `Paginated<T>` (`{ items, total, page, pageSize }`), `getOffset(page, pageSize)` e `toPaginated(items, total, query)` (per `phase-04-gerenciamento-videos-canal/TD-06`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `getOffset`, `toPaginated` | Unit: offset nas bordas (página 1, página N), formato `{ items, total, page, pageSize }` | `src/common/pagination/pagination.util.spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `getOffset(1, 20)` retorna `0` e `getOffset(3, 20)` retorna `40`
- `toPaginated(items, 45, { page: 2, pageSize: 20 })` retorna `{ items, total: 45, page: 2, pageSize: 20 }`
- `@types/multer` consta em `devDependencies` e `Express.Multer.File` resolve em `npx tsc --noEmit`
- `npm run build` conclui sem erros após a instalação

---

### SI-04.2 — Entidade Category, migration e seed

**Description:** Cria a tabela de categorias, a migration reversível e o seed idempotente com a lista inicial, base da seleção de categoria na edição de vídeos.

**Technical actions:**

1. Criar `src/categories/entities/category.entity.ts` — `Category` com `id` (uuid), `slug` (varchar(50), unique), `name` (varchar(100)) e `created_at`, conforme o Data Model (per `phase-04-gerenciamento-videos-canal/TD-02`; per `### Data Model → Category`)
2. Gerar `src/database/migrations/{timestamp}-CreateCategories.ts` com `npm run migration:generate` — cria a tabela e a unique em `slug`, com `down` reversível (per `phase-01-configuracao-base/TD-04`)
3. Criar `src/database/seeds/categories.seed.ts` — constante `CATEGORY_SEED` com as dez categorias do Data Model e `seedCategories(dataSource)` com upsert idempotente por `slug` (`ON CONFLICT (slug) DO NOTHING`); chamar a função em `src/database/seeds/seed.ts` entre `initialize()` e `destroy()` (per `phase-04-gerenciamento-videos-canal/TD-02`)
4. Incluir `DELETE FROM "categories"` depois de `DELETE FROM "videos"` em `cleanAllTables` (`src/test/create-test-data-source.ts`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `Category` | Integration: unique `slug`, NOT NULL, `created_at` preenchido | `src/categories/entities/category.entity.integration-spec.ts` |
| `CreateCategories` | Integration: migration aplica e reverte | `src/database/migrations.integration-spec.ts` |
| `seedCategories` | Integration: insere 10 categorias e uma segunda execução não duplica | `src/database/seeds/categories.seed.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- Inserir duas categorias com o mesmo `slug` falha com violação de unicidade
- `seedCategories` em um banco vazio cria 10 linhas, entre elas `music` com nome `Música` e `education` com nome `Educação`
- Uma segunda execução de `seedCategories` mantém exatamente 10 linhas
- `npm run migration:run` cria a tabela `categories` e `npm run migration:revert` a remove sem erro
- `cleanAllTables` deixa `categories` vazia e continua funcionando com vídeos existentes

---

### SI-04.3 — Colunas de publicação, categoria, thumbnail customizada e contadores em Video

**Description:** Estende a entidade `Video` e a tabela `videos` com descrição, categoria, visibilidade, data de publicação, chave da thumbnail customizada e contadores, mais as constraints que tornam inválidos os estados ilegais.

**Technical actions:**

1. Em `src/videos/entities/video.entity.ts` criar o enum `VideoVisibility` (`public`, `unlisted`; enum Postgres `video_visibility`) e adicionar as colunas `description`, `category_id`, `visibility` (padrão `public`), `published_at`, `custom_thumbnail_key`, `view_count`, `like_count` e `comment_count` (inteiros com padrão 0), com os tipos e a nulabilidade do Data Model (per `phase-04-gerenciamento-videos-canal/TD-01`, `phase-04-gerenciamento-videos-canal/TD-03`, `phase-04-gerenciamento-videos-canal/TD-05`; per `### Data Model → Video (modified)`)
2. Na mesma entidade adicionar `@ManyToOne(() => Category)` `category` sem cascade, `@Index()` em `category_id`, `@Index(['channel_id', 'published_at'])` e os `@Check` `CHK_videos_published_requires_ready` (`published_at IS NULL OR status = 'ready'`) e um por contador (`>= 0`) (per `phase-04-gerenciamento-videos-canal/TD-01`)
3. Gerar `src/database/migrations/{timestamp}-AddVideoManagementColumns.ts` com `npm run migration:generate` — enum, colunas, FK, índices e checks, com `down` reversível; conferir no SQL gerado que os valores existentes recebem `visibility = 'public'` e contadores 0 (per `phase-01-configuracao-base/TD-04`)
4. Estender o helper `seedVideo` de `src/test/e2e-app.ts` para aceitar `category_id`, `visibility`, `published_at`, `custom_thumbnail_key` e os contadores, mantendo os padrões atuais

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `Video` | Integration: padrões (`visibility`, contadores), FK `category_id`, `CHK_videos_published_requires_ready`, checks de contador, enum `video_visibility` | `src/videos/entities/video.entity.integration-spec.ts` |
| `AddVideoManagementColumns` | Integration: migration aplica e reverte sobre linhas existentes | `src/database/migrations.integration-spec.ts` |

**Dependencies:** SI-04.2

**Acceptance criteria:**

- Um vídeo salvo sem os novos campos recebe `visibility: "public"`, `view_count`, `like_count` e `comment_count` iguais a `0`, `description`, `category_id`, `published_at` e `custom_thumbnail_key` nulos
- Gravar `published_at` em um vídeo com `status` diferente de `ready` falha por violação do check `CHK_videos_published_requires_ready`; com `status: "ready"` é aceito
- Gravar um contador negativo falha por violação de check
- Um `category_id` inexistente falha por violação de chave estrangeira
- Um `visibility` fora de `public` e `unlisted` é rejeitado pelo banco
- `npm run migration:run` sobre vídeos já existentes os preserva com os padrões; `npm run migration:revert` remove as colunas, o enum e os checks sem erro

---

### SI-04.4 — Fundação: exceções do Error Catalog e representação VideoDetail

**Description:** Entrega o que as rotas de edição e de listagem compartilham — as exceções novas do Error Catalog, a resposta `VideoDetail` do dono e a resolução da thumbnail efetiva — e já amplia `GET /videos/:publicId` com os campos novos.

**Technical actions:**

1. Adicionar em `src/common/exceptions/domain.exception.ts` as exceções `CategoryNotFoundException` (400), `VideoCategoryRequiredException` (422), `VideoAlreadyPublishedException` (409), `VideoNotPublishedException` (409) e `NicknameAlreadyTakenException` (409) com os códigos e status do `### Error Catalog` (per `phase-02-auth/TD-07`)
2. Estender `VideoResponseDto` e `toVideoResponse` em `src/videos/dto/video-response.dto.ts` com `description`, `categoryId`, `visibility` (`@ApiProperty({ enum: VideoVisibility })`), `publishedAt`, `viewCount`, `likeCount` e `commentCount`, conforme `VideoDetail` (per `### API Contracts → Shared shapes`)
3. Em `src/videos/videos.service.ts` extrair o cálculo da thumbnail para `resolveThumbnail(video)` — usa `custom_thumbnail_key` quando preenchida e, caso contrário, `thumbnail_key`, assinada por `signedGetUrl` — e usá-lo em `getVideo` (per `phase-04-gerenciamento-videos-canal/TD-03`, `phase-04-gerenciamento-videos-canal/TD-04`)
4. Registrar `Category` em `TypeOrmModule.forFeature` de `src/videos/videos.module.ts` para a validação de categoria das SIs seguintes

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Exceções de domínio novas | Unit: cada uma carrega `errorCode`, `httpStatus` e mensagem do catálogo | `src/common/exceptions/domain.exception.spec.ts` |
| `VideosService.resolveThumbnail` | Unit: thumbnail customizada preferida, fallback para a gerada, `null` sem nenhuma (mock storage) | `src/videos/videos.service.spec.ts` |
| `GET /videos/:publicId` | E2E: campos novos no `VideoDetail` e thumbnail efetiva | `test/videos-get.e2e-spec.ts` |

**Dependencies:** SI-04.3

**Acceptance criteria:**

- `GET /videos/:publicId` de um vídeo recém-criado retorna `description: null`, `categoryId: null`, `visibility: "public"`, `publishedAt: null`, `viewCount: 0`, `likeCount: 0` e `commentCount: 0`
- Com `custom_thumbnail_key` preenchida, `thumbnail.url` aponta para essa chave; apagada a chave, volta a apontar para `thumbnail_key`
- Um vídeo sem nenhuma das duas chaves retorna `thumbnail: null`
- `VideoCategoryRequiredException` responde `422`, `CategoryNotFoundException` responde `400` e as demais respondem `409` com os `errorCode` do catálogo

---

### SI-04.5 — Endpoint GET /categories: lista de categorias

**Route:** GET /categories
**Test Specs:** see `nestjs-project/specs/categories-list.plan.md`
**Authorization:** Anonymous (`@Public()`)

**Description:** Expõe a lista somente leitura de categorias da plataforma, consultável sem login, para o seletor de categoria da edição de vídeos.

**Technical actions:**

1. Criar `src/categories/dto/category-response.dto.ts` (`id`, `slug`, `name`) e `src/categories/categories.service.ts` — `findAll()` ordenado por `name` ascendente (per `phase-04-gerenciamento-videos-canal/TD-02`)
2. Criar `src/categories/categories.controller.ts` — `@Controller('categories')`, `@ApiTags('categories')`, `@Public()`, `@SkipThrottle({ default: true })` e `@Get()` com `@ApiOkResponse`, documentando 200 e 429 com `ApiErrorEnvelope` como em `VideosController` (per `phase-04-gerenciamento-videos-canal/TD-08`; per `phase-03-videos/TD-11`)
3. Criar `src/categories/categories.module.ts` (`TypeOrmModule.forFeature([Category])`) e importá-lo em `AppModule`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `CategoriesService.findAll` | Integration: ordenação por `name` e lista vazia, no banco real | `src/categories/categories.service.integration-spec.ts` |
| `CategoriesModule` | Unit: compilation test | `src/categories/categories.module.spec.ts` |

**Dependencies:** SI-04.2

**Acceptance criteria:**

- `GET /categories` sem token retorna `200` com um array de `{ id, slug, name }` ordenado por `name` ascendente
- Com a tabela vazia, `GET /categories` retorna `200` com `[]`
- A 61ª requisição a `/categories` dentro de 60 s retorna `429`
- A aplicação inicializa com `CategoriesModule` sem erro de injeção de dependência

---

### SI-04.6 — Endpoint PATCH /videos/:publicId: editar informações do vídeo

**Route:** PATCH /videos/:publicId
**Test Specs:** see `nestjs-project/specs/videos-update.plan.md`
**Authorization:** Owner (JWT obrigatório; vídeo de terceiros responde `404 VIDEO_NOT_FOUND`)

**Description:** Permite ao dono editar título, descrição, categoria e visibilidade do vídeo por atualização parcial — o contrato único de edição usado pelo painel e por qualquer outra tela.

**Technical actions:**

1. Criar `src/videos/dto/update-video.dto.ts` — `UpdateVideoDto` com `title` (`@IsOptional() @IsString()`, `trim`, `@MinLength(1)`, `@MaxLength(VIDEO_TITLE_MAX_LENGTH)`), `description` (string ou `null`, `@MaxLength(VIDEO_DESCRIPTION_MAX_LENGTH)`), `categoryId` (`@IsUUID()` ou `null`) e `visibility` (`@IsEnum(VideoVisibility)`), todos opcionais, com `@ValidateIf` para aceitar `null` apenas em `description` e `categoryId` (per `phase-04-gerenciamento-videos-canal/TD-09`; per `### API Contracts → Validation Rules — Phase 04 endpoints`)
2. Implementar `VideosService.updateVideo(userId, publicId, dto)` — `findOwnedVideo`; se `categoryId` for um uuid, confirmar a existência da categoria (`CategoryNotFoundException`); se `categoryId` for `null` e o vídeo estiver publicado, lançar `VideoCategoryRequiredException`; aplicar somente as propriedades presentes no DTO, salvar e devolver `VideoDetail` via `resolveThumbnail` (per `phase-04-gerenciamento-videos-canal/TD-01`, `phase-04-gerenciamento-videos-canal/TD-02`, `phase-04-gerenciamento-videos-canal/TD-09`)
3. Adicionar a `VideosController` o handler `@Patch(':publicId')` com `@CurrentUser()`, documentando 200/400/401/404/422/429 com `ApiErrorEnvelope` e `@ApiBody({ type: UpdateVideoDto })` (per `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.updateVideo` | Unit: atualização parcial só dos campos presentes, categoria inexistente, `categoryId: null` com vídeo publicado e não publicado, corpo vazio sem alteração (mock repo) | `src/videos/videos.service.spec.ts` |
| `VideosService.updateVideo` | Integration: persistência real dos campos, `null` limpando descrição e categoria, FK de categoria | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-04.4

**Acceptance criteria:**

- `PATCH /videos/:publicId` com `{ "title": "Aula 1", "description": "Introdução", "categoryId": "<uuid existente>", "visibility": "unlisted" }` retorna `200` com os quatro valores no `VideoDetail` e os persiste
- Enviar apenas `{ "title": "Novo" }` altera somente o título; `description`, `categoryId` e `visibility` ficam como estavam
- `{ "description": null }` limpa a descrição e `{}` retorna `200` sem alterar nada
- `categoryId` com uuid inexistente retorna `400` com `errorCode: "CATEGORY_NOT_FOUND"`
- `{ "categoryId": null }` em um vídeo publicado retorna `422` com `errorCode: "VIDEO_CATEGORY_REQUIRED"`; em um vídeo não publicado retorna `200`
- `title` vazio, `title` com 256 caracteres, `visibility: "private"` ou propriedade desconhecida (`status`, `publishedAt`) retornam `400` com `errorCode: "VALIDATION_ERROR"`
- Vídeo de outro usuário ou `publicId` inexistente retorna `404` com `errorCode: "VIDEO_NOT_FOUND"`; sem token retorna `401`

---

### SI-04.7 — Endpoint POST /videos/:publicId/publish: publicar vídeo

**Route:** POST /videos/:publicId/publish
**Test Specs:** see `nestjs-project/specs/videos-publish.plan.md`
**Authorization:** Owner (JWT obrigatório; vídeo de terceiros responde `404 VIDEO_NOT_FOUND`)

**Description:** Move o vídeo de rascunho para publicado como transição explícita, concentrando em um só lugar as pré-condições do TD-01 (processamento concluído e categoria).

**Technical actions:**

1. Implementar `VideosService.publishVideo(userId, publicId)` — `findOwnedVideo`; verificar nesta ordem `status === ready` (`VideoNotReadyException`), `published_at` nulo (`VideoAlreadyPublishedException`) e `category_id` preenchido (`VideoCategoryRequiredException`); gravar `published_at` com o instante atual e devolver `VideoDetail` (per `phase-04-gerenciamento-videos-canal/TD-01`, `phase-04-gerenciamento-videos-canal/TD-09`)
2. Adicionar a `VideosController` o handler `@Post(':publicId/publish')` com `@HttpCode(200)` e `@CurrentUser()`, documentando 200/401/404/409/422/429 com `ApiErrorEnvelope` (per `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.publishVideo` | Unit: ordem das pré-condições (`draft`, `processing`, `error`, já publicado, sem categoria) e caminho feliz (mock repo) | `src/videos/videos.service.spec.ts` |
| `VideosService.publishVideo` | Integration: `published_at` persistido e check `CHK_videos_published_requires_ready` respeitado no banco real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-04.6

**Acceptance criteria:**

- `POST /videos/:publicId/publish` de um vídeo `ready` com categoria retorna `200` com `publishedAt` em ISO 8601 e `visibility` inalterada
- Vídeo com `status` `draft`, `processing` ou `error` retorna `409` com `errorCode: "VIDEO_NOT_READY"` e `published_at` continua nulo
- Vídeo `ready` sem categoria retorna `422` com `errorCode: "VIDEO_CATEGORY_REQUIRED"`
- Vídeo já publicado retorna `409` com `errorCode: "VIDEO_ALREADY_PUBLISHED"` e o `published_at` original não muda
- Vídeo de outro usuário ou `publicId` inexistente retorna `404` com `errorCode: "VIDEO_NOT_FOUND"`; sem token retorna `401`

---

### SI-04.8 — Endpoint POST /videos/:publicId/unpublish: despublicar vídeo

**Route:** POST /videos/:publicId/unpublish
**Test Specs:** see `nestjs-project/specs/videos-unpublish.plan.md`
**Authorization:** Owner (JWT obrigatório; vídeo de terceiros responde `404 VIDEO_NOT_FOUND`)

**Description:** Devolve um vídeo publicado ao rascunho, mantendo categoria, visibilidade e demais campos, e o retira de qualquer listagem pública.

**Technical actions:**

1. Implementar `VideosService.unpublishVideo(userId, publicId)` — `findOwnedVideo`; lançar `VideoNotPublishedException` quando `published_at` já é nulo; caso contrário gravar `published_at = NULL` e devolver `VideoDetail` (per `phase-04-gerenciamento-videos-canal/TD-01`, `phase-04-gerenciamento-videos-canal/TD-09`)
2. Adicionar a `VideosController` o handler `@Post(':publicId/unpublish')` com `@HttpCode(200)` e `@CurrentUser()`, documentando 200/401/404/409/429 com `ApiErrorEnvelope` (per `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.unpublishVideo` | Unit: caminho feliz e vídeo não publicado (mock repo) | `src/videos/videos.service.spec.ts` |
| `VideosService.unpublishVideo` | Integration: `published_at` volta a nulo e os demais campos permanecem no banco real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-04.7

**Acceptance criteria:**

- `POST /videos/:publicId/unpublish` de um vídeo publicado retorna `200` com `publishedAt: null`, mantendo `categoryId` e `visibility`
- Depois de despublicado, o vídeo pode ser publicado de novo com `POST /videos/:publicId/publish` e recebe um novo `publishedAt`
- Vídeo que não está publicado retorna `409` com `errorCode: "VIDEO_NOT_PUBLISHED"`
- Vídeo de outro usuário ou `publicId` inexistente retorna `404` com `errorCode: "VIDEO_NOT_FOUND"`; sem token retorna `401`

---

### SI-04.9 — Endpoint PUT /videos/:publicId/thumbnail: thumbnail customizada

**Route:** PUT /videos/:publicId/thumbnail
**Test Specs:** see `nestjs-project/specs/videos-thumbnail.plan.md`
**Authorization:** Owner (JWT obrigatório; vídeo de terceiros responde `404 VIDEO_NOT_FOUND`)

**Description:** Recebe a imagem por `multipart/form-data`, valida o conteúdo antes de gravar e a armazena sob uma chave própria, sem sobrescrever a thumbnail gerada pelo worker.

**Technical actions:**

1. Criar `src/videos/image-type.util.ts` com `detectImageType(buffer)` (magic number de JPEG, PNG e WebP; devolve o tipo ou `null`) e `src/videos/thumbnail-file.validator.ts` com `ThumbnailFileValidator`, um `FileValidator` que usa `detectImageType` (**desvio do plano original**, ver a nota abaixo)
2. Implementar `VideosService.replaceThumbnail(userId, publicId, file)` — `findOwnedVideo`; detectar o tipo pelos bytes com `detectImageType` (tipo não detectado → `422`); derivar a extensão do tipo detectado (`THUMBNAIL_EXTENSIONS`, nunca do nome do arquivo); gravar com `StorageService.putObject(key, buffer, contentType)` em `videos/{id}/thumbnail-custom.{ext}`; atualizar `custom_thumbnail_key`; só depois remover o objeto anterior com `deleteObject` quando a chave antiga existir e for diferente da nova; devolver `VideoDetail` (per `phase-04-gerenciamento-videos-canal/TD-03`)
3. Adicionar a `VideosController` o handler `@Put(':publicId/thumbnail')` com `@UseInterceptors(FileInterceptor('file', { limits: { fileSize: THUMBNAIL_MAX_BYTES } }))` e `@UploadedFile()` com `new ParseFilePipe({ validators: [new MaxFileSizeValidator({ maxSize: THUMBNAIL_MAX_BYTES }), new ThumbnailFileValidator()], errorHttpStatusCode: 422 })` (per `phase-04-gerenciamento-videos-canal/TD-03`)
4. Documentar a rota com `@ApiConsumes('multipart/form-data')`, `@ApiBody` com o campo binário `file` e as respostas 200/401/404/413/422/429 com `ApiErrorEnvelope` (per `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `detectImageType`, `ThumbnailFileValidator` | Unit: JPEG, PNG e WebP detectados pelos bytes; texto renomeado para `.png` rejeitado | `src/videos/image-type.util.spec.ts`, `src/videos/thumbnail-file.validator.spec.ts` |
| `VideosService.replaceThumbnail` | Unit: chave e extensão por tipo, remoção do objeto antigo apenas quando a chave muda, falha de storage sem alterar o banco (mock storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.replaceThumbnail` | Integration: objeto gravado no MinIO real com o `Content-Type` detectado, `custom_thumbnail_key` persistida e `thumbnail_key` gerada preservada | `src/videos/videos.service.integration-spec.ts` |

**Desvio registrado na implementação (SI-04.9):** o plano original usava `ParseFilePipeBuilder` com `addFileTypeValidator` e `overrideMimeType: true`. O Nest instalado (11.1.16) não tem `overrideMimeType`, e o `FileTypeValidator` embutido carrega `file-type` (ESM), que falha sob o Jest (CJS) e devolvia `422` para um PNG válido. Foi trocado pelo validador próprio acima, sem nova dependência; o contrato (JPEG, PNG ou WebP por magic number, até 2 MiB, `422` para tipo inválido ou arquivo ausente) não mudou. Fonte: `progress.md`, SI-04.9; `library-refs.md`, item Deviation.

**Dependencies:** SI-04.1, SI-04.4

**Acceptance criteria:**

- `PUT /videos/:publicId/thumbnail` com um PNG válido de menos de 2 MiB retorna `200` com `thumbnail.url` apontando para `videos/{id}/thumbnail-custom.png` e o objeto existe no storage
- O arquivo gerado pelo worker (`thumbnail_key`) permanece no banco e no storage depois da troca
- Um segundo envio de JPEG substitui a chave por `thumbnail-custom.jpg` e o objeto `.png` anterior deixa de existir
- Um arquivo de texto renomeado para `foto.png` (conteúdo que não é imagem) retorna `422` e nada é gravado
- Um arquivo de 2 MiB + 1 byte retorna `413`; a requisição sem a parte `file` retorna `422`
- Vídeo de outro usuário ou `publicId` inexistente retorna `404` com `errorCode: "VIDEO_NOT_FOUND"`; sem token retorna `401`

---

### SI-04.10 — Painel: consulta paginada do canal com status derivado

**Description:** Implementa no `VideosService` a consulta que alimenta o painel de gerenciamento — vídeos do próprio canal em qualquer status, filtráveis pelo rótulo derivado, ordenáveis e paginados — com thumbnail assinada e contadores por item.

**Technical actions:**

1. Criar `src/videos/dto/panel-query.dto.ts` — `PanelQueryDto extends PaginationQueryDto` com `status` (`@IsOptional() @IsIn(['draft','processing','published','error'])`), `sortBy` (`created_at` ou `published_at`, padrão `created_at`) e `order` (`asc` ou `desc`, padrão `desc`) (per `phase-04-gerenciamento-videos-canal/TD-06`; per `### API Contracts → GET /videos`)
2. Criar `src/videos/dto/panel-video.dto.ts` — `PanelVideoDto` (`publicId`, `title`, `status` como rótulo, `visibility`, `thumbnail`, `viewCount`, `likeCount`, `commentCount`, `publishedAt`, `createdAt`) e `toPanelVideo(video, thumbnail)`, com `@ApiProperty` nos campos anuláveis (per `phase-04-gerenciamento-videos-canal/TD-04`, `phase-04-gerenciamento-videos-canal/TD-05`)
3. Criar `src/videos/video-panel-status.util.ts` — `toPanelStatus(video)` e `panelStatusCondition(status)`, a mesma regra em TypeScript e em condição SQL: `published` quando `published_at` não é nulo, depois `error`, `processing` e, por exclusão, `draft` (per `phase-04-gerenciamento-videos-canal/TD-01`; per `### Data Model → Video (modified)`)
4. Implementar `VideosService.listOwnVideos(userId, query)` — resolve o canal por `channels.user_id` (`ChannelNotFoundException`), aplica o filtro de `status`, ordena por `sortBy`/`order` com `NULLS LAST` e desempate por `id`, usa `getOffset`, conta o `total` e devolve `Paginated<PanelVideoDto>` com a thumbnail de `resolveThumbnail` por item (per `phase-04-gerenciamento-videos-canal/TD-06`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `toPanelStatus` | Unit: precedência `published` > `error` > `processing` > `draft` para cada combinação de `status` e `published_at` | `src/videos/video-panel-status.util.spec.ts` |
| `VideosService.listOwnVideos` | Unit: canal ausente e mapeamento de itens com thumbnail (mock repo/storage) | `src/videos/videos.service.spec.ts` |
| `VideosService.listOwnVideos` | Integration: paginação e `total`, filtro por cada rótulo, ordenação por `created_at` e por `published_at` com `NULLS LAST`, isolamento por canal, no banco real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-04.1, SI-04.4

**Acceptance criteria:**

- Com 25 vídeos no canal, a página 1 de `pageSize` 20 traz 20 itens com `total: 25` e a página 2 traz 5
- O filtro `status=published` retorna só vídeos com `published_at` preenchido; `status=draft` retorna os não publicados em `draft` ou `ready`; `processing` e `error` retornam apenas o respectivo `status`
- A ordenação `sortBy=published_at&order=desc` coloca os vídeos não publicados por último; itens com o mesmo valor de ordenação mantêm ordem estável por `id`
- Cada item traz `viewCount`, `likeCount` e `commentCount` (0 por padrão) e a thumbnail efetiva
- Vídeos de outro canal nunca aparecem, e um usuário sem canal recebe `CHANNEL_NOT_FOUND`

---

### SI-04.11 — Endpoint GET /videos: painel de gerenciamento do canal

**Route:** GET /videos
**Test Specs:** see `nestjs-project/specs/videos-panel.plan.md`
**Authorization:** Owner (JWT obrigatório; lista apenas os vídeos do canal do próprio usuário)

**Description:** Expõe o painel de gerenciamento — a listagem paginada dos vídeos do próprio canal, em qualquer status, com thumbnail, título, contadores, data de publicação e rótulo de status — de onde cada linha aponta para as rotas de edição e publicação por `publicId`.

**Technical actions:**

1. Adicionar a `VideosController` o handler `@Get()` com `@Query() query: PanelQueryDto` e `@CurrentUser()`, chamando `VideosService.listOwnVideos`; declará-lo antes de `@Get(':publicId')` no arquivo por clareza (per `phase-04-gerenciamento-videos-canal/TD-06`)
2. Documentar a rota com `@ApiOkResponse` para `Paginated<PanelVideoDto>` (schema genérico com `getSchemaPath`), `@ApiQuery` dos cinco parâmetros e as respostas 400/401/429 com `ApiErrorEnvelope` (per `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `PanelQueryDto` | Unit: valores padrão (`page` 1, `pageSize` 20, `sortBy` `created_at`, `order` `desc`) e limites | `src/videos/dto/panel-query.dto.spec.ts` |

**Dependencies:** SI-04.10

**Acceptance criteria:**

- `GET /videos` sem parâmetros retorna `200` com `{ items, total, page: 1, pageSize: 20 }`, ordenado por `created_at` decrescente
- `GET /videos?status=published&pageSize=5&sortBy=published_at&order=asc` aplica filtro, tamanho de página e ordenação pedidos
- `pageSize=51`, `page=0`, `status=ready` ou `sortBy=title` retornam `400` com `errorCode: "VALIDATION_ERROR"`
- Cada item contém `publicId`, `title`, `status` (rótulo), `visibility`, `thumbnail`, `viewCount`, `likeCount`, `commentCount`, `publishedAt` e `createdAt`
- Um usuário só vê os vídeos do próprio canal; sem token retorna `401`
- `GET /videos/:publicId` continua respondendo ao detalhe do vídeo e não é capturado pela rota de listagem

---

### SI-04.12 — Endpoint PATCH /channels/me: editar nickname, nome e descrição do canal

**Route:** PATCH /channels/me
**Test Specs:** see `nestjs-project/specs/channels-update.plan.md`
**Authorization:** Authenticated (JWT obrigatório; edita somente o canal do próprio usuário)

**Description:** Permite ao dono do canal alterar nickname, nome e descrição por atualização parcial, com nickname único e validado pelo mesmo alfabeto da Fase 02.

**Technical actions:**

1. Criar `src/channels/dto/update-channel.dto.ts` — `UpdateChannelDto` com `nickname` (`@Transform` para `trim` + minúsculas, `@Matches(/^[a-z0-9_]{3,50}$/)`), `name` (`trim`, 1 a 50 caracteres) e `description` (string ou `null`, até 1000 caracteres), todos opcionais (per `phase-04-gerenciamento-videos-canal/TD-07`, `phase-02-auth/TD-10`; per `### API Contracts → Validation Rules — Phase 04 endpoints`)
2. Criar `src/channels/dto/channel-detail.dto.ts` — `ChannelDetailDto` (`nickname`, `name`, `description`, `createdAt`, `updatedAt`) e `toChannelDetail(channel)`, com `@ApiProperty` no campo anulável
3. Implementar `ChannelsService.updateChannel(userId, dto)` — resolver o canal por `user_id` (`ChannelNotFoundException`); quando o nickname muda, rejeitar com `NicknameAlreadyTakenException` se outro canal já o possui e também mapear a violação de unicidade de `nickname` (`isPgUniqueViolationOnColumn`) para a mesma exceção; aplicar só as propriedades presentes e devolver `ChannelDetailDto` (per `phase-04-gerenciamento-videos-canal/TD-07`)
4. Criar `src/channels/channels.controller.ts` — `@Controller('channels')`, `@ApiTags('channels')`, `@ApiBearerAuth('access-token')`, `@SkipThrottle({ default: true })` e `@Patch('me')` com `@CurrentUser()`, documentando 200/400/401/404/409/429 com `ApiErrorEnvelope`; registrar o controller em `ChannelsModule` e importar `ChannelsModule` em `AppModule` se ainda não estiver (per `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `ChannelsService.updateChannel` | Unit: atualização parcial, mesmo nickname do próprio canal, nickname de outro canal, violação de unicidade concorrente, canal ausente (mock) | `src/channels/channels.service.spec.ts` |
| `ChannelsService.updateChannel` | Integration: persistência real, unicidade e liberação do nickname antigo no banco | `src/channels/channels.service.integration-spec.ts` |

**Dependencies:** SI-04.4

**Acceptance criteria:**

- `PATCH /channels/me` com `{ "nickname": "meu_canal", "name": "Meu Canal", "description": "Vídeos de teste" }` retorna `200` com os três valores e os persiste
- Enviar apenas `{ "name": "Novo Nome" }` altera só o nome; `{ "description": null }` limpa a descrição; `{}` retorna `200` sem alterar nada
- `nickname: "MeuCanal"` é gravado como `meucanal` (convertido para minúsculas antes de validar)
- Nickname já usado por outro canal retorna `409` com `errorCode: "NICKNAME_ALREADY_TAKEN"`; enviar o nickname atual do próprio canal retorna `200`
- O nickname antigo fica livre: outro usuário consegue assumi-lo logo depois da troca
- `nickname` com 2 caracteres, com `-` ou espaço, `name` vazio ou com 51 caracteres, `description` com 1001 caracteres e propriedade desconhecida (`user_id`) retornam `400` com `errorCode: "VALIDATION_ERROR"`
- Sem token retorna `401`; usuário sem canal retorna `404` com `errorCode: "CHANNEL_NOT_FOUND"`

---

### SI-04.13 — Endpoint GET /channels/:nickname: página pública do canal

**Route:** GET /channels/:nickname
**Test Specs:** see `nestjs-project/specs/channels-get.plan.md`
**Authorization:** Anonymous (`@Public()`)

**Description:** Expõe as informações públicas do canal (nickname, nome e descrição) para qualquer visitante, sem login.

**Technical actions:**

1. Implementar `ChannelsService.findByNickname(nickname)` — busca exata pelo nickname já em minúsculas; lança `ChannelNotFoundException` quando não existe; devolve `ChannelDetailDto` (per `phase-04-gerenciamento-videos-canal/TD-08`)
2. Adicionar a `ChannelsController` o handler `@Public() @Get(':nickname')`, documentando 200/404/429 com `ApiErrorEnvelope` (per `phase-04-gerenciamento-videos-canal/TD-08`, `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `ChannelsService.findByNickname` | Integration: canal existente, inexistente e nickname em maiúsculas não encontrado, no banco real | `src/channels/channels.service.integration-spec.ts` |

**Dependencies:** SI-04.12

**Acceptance criteria:**

- `GET /channels/:nickname` sem token retorna `200` com `nickname`, `name`, `description`, `createdAt` e `updatedAt` do canal
- O corpo não expõe `id`, `user_id` nem dados do usuário
- Nickname inexistente retorna `404` com `errorCode: "CHANNEL_NOT_FOUND"`
- Depois de `PATCH /channels/me` trocar o nickname, a rota responde pelo novo e passa a retornar `404` para o antigo

---

### SI-04.14 — Endpoint GET /channels/:nickname/videos: lista pública de vídeos do canal

**Route:** GET /channels/:nickname/videos
**Test Specs:** see `nestjs-project/specs/channels-videos.plan.md`
**Authorization:** Anonymous (`@Public()`; somente vídeos publicados, `public` e `ready`)

**Description:** Lista, para qualquer visitante, apenas os vídeos publicados e públicos do canal — nunca rascunhos, não listados nem em processamento — paginados e ordenados do mais recente para o mais antigo.

**Technical actions:**

1. Criar `src/videos/dto/public-video.dto.ts` — `PublicVideoDto` (`publicId`, `title`, `thumbnail`, `durationSeconds`, `viewCount`, `publishedAt`) e `toPublicVideo(video, thumbnail)`, com `@ApiProperty` nos campos anuláveis (per `phase-04-gerenciamento-videos-canal/TD-04`, `phase-04-gerenciamento-videos-canal/TD-08`)
2. Implementar `VideosService.listPublicVideos(channelId, query)` — filtra pelo predicado público (`published_at IS NOT NULL`, `visibility = 'public'`, `status = 'ready'`), ordena por `published_at` decrescente e `id`, pagina com `getOffset` e devolve `Paginated<PublicVideoDto>` com a thumbnail de `resolveThumbnail` (per `phase-04-gerenciamento-videos-canal/TD-06`; per `### Data Model → Video (modified)`)
3. Adicionar a `ChannelsService` o método `findEntityByNickname(nickname)` (`ChannelNotFoundException` quando ausente), reutilizado por `findByNickname`; importar `VideosModule` em `ChannelsModule` para injetar `VideosService` no controller sem dependência circular
4. Adicionar a `ChannelsController` o handler `@Public() @Get(':nickname/videos')` com `@Query() query: PaginationQueryDto`, documentando 200/400/404/429 com `ApiErrorEnvelope` e o schema genérico `Paginated<PublicVideoDto>` (per `phase-03-videos/TD-11`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService.listPublicVideos` | Integration: exclui rascunho, `processing`, `error`, `unlisted` e despublicado; ordena por `published_at` decrescente; pagina e conta `total`, no banco real | `src/videos/videos.service.integration-spec.ts` |
| `ChannelsService.findEntityByNickname` | Unit: canal encontrado e `ChannelNotFoundException` (mock repo) | `src/channels/channels.service.spec.ts` |

**Dependencies:** SI-04.13, SI-04.10, SI-04.8

**Acceptance criteria:**

- `GET /channels/:nickname/videos` sem token retorna `200` apenas com os vídeos `ready`, publicados e `public` desse canal, do mais recente para o mais antigo
- Um vídeo `unlisted`, um não publicado e um despublicado depois de publicado não aparecem; ao publicar de novo o vídeo reaparece
- Cada item contém `publicId`, `title`, `thumbnail`, `durationSeconds`, `viewCount` e `publishedAt`, e não expõe `status`, `visibility` nem `errorReason`
- `page` e `pageSize` paginam a lista e `total` conta apenas os vídeos públicos
- `pageSize=51` retorna `400` com `errorCode: "VALIDATION_ERROR"`; nickname inexistente retorna `404` com `errorCode: "CHANNEL_NOT_FOUND"`
- Vídeos de outro canal não aparecem na lista

---

### SI-04.15 — Fluxo ponta a ponta, OpenAPI e documentação

**Description:** Prova o ciclo completo de gerenciamento (editar, publicar, listar no painel e na página pública, despublicar) com infraestrutura real e atualiza o contrato OpenAPI, o `api.http`, o README e o `CLAUDE.md` no mesmo commit, conforme o checkpoint de documentação.

**Technical actions:**

1. Criar `test/videos-management.e2e-spec.ts` — sobe `AppModule` com PostgreSQL e MinIO reais e percorre: seed de categorias, vídeo `ready` criado com `seedVideo`, `PATCH /videos/:publicId`, `PUT /videos/:publicId/thumbnail` com um PNG real, `POST .../publish`, `GET /videos` (painel), `PATCH /channels/me`, `GET /channels/:nickname` e `GET /channels/:nickname/videos` anônimos, `POST .../unpublish` e nova consulta pública vazia; inclui um segundo usuário recebendo `404` nas rotas do vídeo (per `phase-04-gerenciamento-videos-canal/TD-08`, `phase-04-gerenciamento-videos-canal/TD-09`)
2. Regenerar `openapi.json` com `npm run openapi:export` para incluir `/categories`, `/channels/me`, `/channels/{nickname}`, `/channels/{nickname}/videos`, `GET /videos`, `PATCH /videos/{publicId}`, `/videos/{publicId}/publish`, `/videos/{publicId}/unpublish`, `/videos/{publicId}/thumbnail` e seus schemas de erro (per `openapi-docs-nestjs/TD-02`)
3. Acrescentar a `api.http` as requisições das novas rotas, incluindo o `multipart/form-data` da thumbnail
4. Atualizar `nestjs-project/README.md` com as rotas e regras da fase (fluxo rascunho → publicação, visibilidade `public` e `unlisted`, limites da thumbnail de 2 MiB em JPEG/PNG/WebP, paginação com `pageSize` máximo 50, fronteira de acesso anônimo) e com `npm run seed` para as categorias
5. Atualizar `nestjs-project/CLAUDE.md` com uma seção de gerenciamento de vídeos e canal que descreva apenas o que existe no código — módulos `categories`, `videos` e `channels`, o predicado de listagem pública, o rótulo de status do painel e as limitações conhecidas (contadores só lidos nesta fase; vídeo `unlisted` sem acesso por link até a Fase 05; nickname antigo liberado sem reserva)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Gerenciamento de vídeos e canal | E2E: editar → thumbnail → publicar → painel → página pública → despublicar, com isolamento entre usuários | `test/videos-management.e2e-spec.ts` |
| `openapi.json` | Integration: exportação reproduz o contrato com as rotas da fase | `src/openapi-export.integration-spec.ts` |

**Dependencies:** SI-04.5, SI-04.9, SI-04.11, SI-04.14

**Acceptance criteria:**

- O fluxo completo roda sem intervenção manual: o vídeo publicado aparece em `GET /videos` com rótulo `published` e em `GET /channels/:nickname/videos`; depois de `unpublish` deixa a lista pública e volta ao painel como `draft`
- Um vídeo `unlisted` publicado aparece no painel e nunca na lista pública
- `openapi.json` lista as novas rotas e seus schemas de erro; uma segunda execução de `npm run openapi:export` não gera diferença
- As requisições de `api.http` cobrem as rotas novas e o README descreve o seed de categorias e os limites da thumbnail
- O `CLAUDE.md` do subprojeto descreve os módulos e as limitações conhecidas sem mencionar nada que não exista no código

---

## Technical Specifications

### Data Model

#### Category

Table `categories` (entity `src/categories/entities/category.entity.ts`, migration created in SI-04.2). A read-only reference list: rows are inserted by the seed (`npm run seed`), never through the API *(per phase-04-gerenciamento-videos-canal/TD-02)*.

| Field | Type | Constraints |
|-------|------|-------------|
| id | uuid | PK, generated (`uuid_generate_v4()`, same as the existing tables) |
| slug | varchar(50) | unique, not null — stable machine identifier (e.g. `music`) |
| name | varchar(100) | not null — display name in Portuguese |
| created_at | timestamp | not null, default `now()` (`@CreateDateColumn`) |

**Relations:** `Category` has many `Video` (many-to-one from `Video.category` via `category_id`; no `ON DELETE` cascade — default `NO ACTION`).
**Indexes:** unique on `slug`.
**Seed content** *(plan-level constant; TD-02 leaves the list open)*: `music` Música, `gaming` Jogos, `education` Educação, `entertainment` Entretenimento, `sports` Esportes, `news` Notícias, `technology` Tecnologia, `travel` Viagens, `comedy` Comédia, `film` Filmes e animação. The seed is idempotent: it upserts by `slug` (`ON CONFLICT (slug) DO NOTHING`), so running it twice leaves 10 rows.

#### Video (modified)

Columns added to the Phase 03 table `videos` by the migration of SI-04.3. Existing columns and the worker contract are unchanged *(per phase-04-gerenciamento-videos-canal/TD-01)*.

| Field | Type | Constraints |
|-------|------|-------------|
| description | text | nullable — free text, at most 5,000 characters (enforced by `UpdateVideoDto`) |
| category_id | uuid | nullable, FK → `categories(id)` — optional on drafts, required to publish *(per TD-02, TD-01)* |
| visibility | enum `video_visibility` | not null, default `public`; values `public`, `unlisted` *(per TD-01)* |
| published_at | timestamp | nullable — set by the publish action; `NULL` means not published *(per TD-01)* |
| custom_thumbnail_key | varchar(255) | nullable — object key `videos/{id}/thumbnail-custom.{ext}` of the owner's image; never written by the worker *(per TD-03)* |
| view_count | integer | not null, default 0, `CHECK (view_count >= 0)` *(per TD-05)* |
| like_count | integer | not null, default 0, `CHECK (like_count >= 0)` *(per TD-05)* |
| comment_count | integer | not null, default 0, `CHECK (comment_count >= 0)` *(per TD-05)* |

**Relations:** `Video` belongs to one `Category` (optional) via `category_id`; the `Channel` relation is unchanged.
**Indexes:** non-unique on `category_id` (foreign key lookup); composite on `(channel_id, published_at)` for the panel ordering and the public channel list.
**Check constraints:** `CHK_videos_published_requires_ready` — `published_at IS NULL OR status = 'ready'`, so an unprocessed video can never be published *(per TD-01)*; one non-negative check per counter.
**Published predicate:** a video is *published* when `published_at IS NOT NULL`. The word "draft" in the API means `published_at IS NULL` *(per TD-01)*.
**Public predicate** (what anonymous listings return): `published_at IS NOT NULL AND visibility = 'public' AND status = 'ready'` *(per TD-08)*. `unlisted` videos never appear in any listing.
**Panel status label** (derived, never stored) *(per TD-01)*, evaluated in this order: `published` when `published_at IS NOT NULL`; `error` when `status = 'error'`; `processing` when `status = 'processing'`; otherwise `draft` (covers both an upload still in progress and a processed video not yet published).
**Effective thumbnail:** `custom_thumbnail_key` when set, otherwise the generated `thumbnail_key` *(per TD-03)*; delivered as a presigned GET URL `{ url, expiresAt }` with the Phase 03 expiry (`VIDEO_URL_EXPIRATION_SECONDS`, default 3600) *(per TD-04)*.
**Counters:** `view_count`, `like_count` and `comment_count` are only read in Phase 04; Phases 05 and 06 own their increments *(per TD-05)*.

#### Channel (unchanged schema)

The `channels` table is not altered: `name` varchar(50), `nickname` varchar(50) unique, `description` text nullable already exist. Phase 04 only adds update rules (see `PATCH /channels/me`).

### API Contracts

All routes follow the Phase 03 conventions: no `/api` prefix, errors in the inherited `{ statusCode, error, message }` shape (per phase-02-auth/TD-07), the global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) rejecting unknown properties (per phase-02-auth/TD-06), and the named throttler `videos` (60 requests per 60 s per client by default; each new controller adds `@SkipThrottle({ default: true })` exactly like `VideosController`, per phase-03-videos/TD-11). Routes marked *Anonymous* carry `@Public()`; every other route requires `Authorization: Bearer <access token>`. `:publicId` is the video's `public_id`.

**Shared shapes**

- `Thumbnail`: `{ url: string, expiresAt: string }` (ISO 8601) or `null` when the video has no thumbnail yet — a presigned GET URL signed with the public storage endpoint *(per TD-04)*.
- `Paginated<T>`: `{ items: T[], total: number, page: number, pageSize: number }` *(per TD-06)*. Query parameters `page` (integer ≥ 1, default 1) and `pageSize` (integer 1–50, default 20; the maximum of 50 and the default of 20 are plan-level values).
- `VideoDetail` (owner representation, returned by `GET /videos/:publicId`, `PATCH /videos/:publicId`, `POST /videos/:publicId/publish`, `POST /videos/:publicId/unpublish` and `PUT /videos/:publicId/thumbnail`): every Phase 03 field of `VideoResponseDto` (`publicId`, `title`, `originalFilename`, `contentType`, `sizeBytes`, `status`, `errorReason`, `durationSeconds`, `width`, `height`, `videoCodec`, `audioCodec`, `bitRate`, `createdAt`, `updatedAt`) plus `description: string | null`, `categoryId: string | null`, `visibility: "public" | "unlisted"`, `publishedAt: string | null`, `viewCount: number`, `likeCount: number`, `commentCount: number`; `status` keeps the pipeline value (`draft | processing | ready | error`) and `thumbnail` is the effective thumbnail.

#### GET /categories (SI-04.5)

Lists the platform categories *(per TD-02)*. Anonymous *(per TD-08)*.

**Response 200:**
- array of `{ id: string (uuid), slug: string, name: string }`, ordered by `name` ascending; `[]` when no category is seeded

**Error responses:**
- 429: when the `videos` throttler limit is exceeded

---

#### GET /videos/:publicId (SI-04.4)

Phase 03 route, owner-only; its response is extended to `VideoDetail`.

**Request headers:**
- Authorization: Bearer <access token>

**Response 200:** `VideoDetail`.

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 429: when the `videos` throttler limit is exceeded

---

#### PATCH /videos/:publicId (SI-04.6)

Partial edit of the video information by its owner *(per TD-09)*. Only the properties present in the body change; an empty body `{}` is a valid no-op that returns the current state. Allowed in any pipeline status and whether or not the video is published.

**Request headers:**
- Authorization: Bearer <access token>
- Content-Type: application/json

**Request body:**
- title: string, optional — trimmed, 1 to 255 characters
- description: string | null, optional — at most 5,000 characters; `null` clears it
- categoryId: string | null, optional — uuid of an existing category; `null` clears it (rejected while the video is published)
- visibility: string, optional — `public` or `unlisted`

**Response 200:** `VideoDetail`.

**Error responses:**
- 400 VALIDATION_ERROR: when a property fails validation (empty or 256+ character `title`, `description` over 5,000 characters, `categoryId` not a uuid, `visibility` outside the enum, unknown property such as `status` or `publishedAt`)
- 400 CATEGORY_NOT_FOUND: when `categoryId` is a well-formed uuid that matches no category
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 422 VIDEO_CATEGORY_REQUIRED: when `categoryId: null` is sent for a video that is already published
- 429: when the `videos` throttler limit is exceeded

---

#### POST /videos/:publicId/publish (SI-04.7)

Moves a video from draft to published *(per TD-01, TD-09)*: sets `published_at` to the current instant. The `visibility` already stored on the video applies (default `public`, changed through `PATCH`). The title can never be empty (the column is `NOT NULL` and `PATCH` rejects an empty `title`), so the publish preconditions are processing complete and a category.

**Request headers:**
- Authorization: Bearer <access token>

**Response 200:** `VideoDetail` with `publishedAt` set.

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_NOT_READY: when the pipeline `status` is not `ready` (checked first)
- 409 VIDEO_ALREADY_PUBLISHED: when `published_at` is already set (checked second); `published_at` is not changed
- 422 VIDEO_CATEGORY_REQUIRED: when the video has no category (checked third)
- 429: when the `videos` throttler limit is exceeded

---

#### POST /videos/:publicId/unpublish (SI-04.8)

Returns a published video to draft *(per TD-01, TD-09)*: sets `published_at` to `NULL`; `visibility`, category and the other fields are kept.

**Request headers:**
- Authorization: Bearer <access token>

**Response 200:** `VideoDetail` with `publishedAt: null`.

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 409 VIDEO_NOT_PUBLISHED: when `published_at` is already `NULL`
- 429: when the `videos` throttler limit is exceeded

---

#### PUT /videos/:publicId/thumbnail (SI-04.9)

Replaces the custom thumbnail through the API *(per TD-03, TD-09)*: the bytes are validated, stored under `videos/{id}/thumbnail-custom.{ext}` and recorded in `custom_thumbnail_key`; the generated `thumbnail_key` is left untouched and remains the fallback. The extension is derived from the detected content type (`jpg`, `png`, `webp`), never from the client file name. When a previous custom thumbnail used a different key, it is deleted after the new one is saved.

**Request headers:**
- Authorization: Bearer <access token>
- Content-Type: multipart/form-data

**Request body (multipart):**
- file: binary, required — JPEG, PNG or WebP detected from the file's magic number (not from `Content-Type`), at most 2 MiB (2,097,152 bytes)

**Response 200:** `VideoDetail` whose `thumbnail` is the new custom image.

**Error responses:**
- 401: when the access token is missing or invalid
- 404 VIDEO_NOT_FOUND: when the video does not exist or is not owned by the caller
- 413 (no errorCode): when the file is larger than 2 MiB (multer `LIMIT_FILE_SIZE`, mapped by Nest)
- 422 (no errorCode): when the `file` part is missing or its detected type is not JPEG, PNG or WebP (framework `ParseFilePipe` error)
- 429: when the `videos` throttler limit is exceeded

---

#### GET /videos (SI-04.11)

The channel management panel: the caller's own videos in every status *(per TD-06, TD-04, TD-05)*. The route is owner-scoped by construction — it lists only the videos of the channel whose `user_id` equals the JWT `sub`.

**Request headers:**
- Authorization: Bearer <access token>

**Request query parameters:**
- page: integer, optional — ≥ 1, default 1
- pageSize: integer, optional — 1 to 50, default 20
- status: string, optional — panel status label filter: `draft`, `processing`, `published` or `error`
- sortBy: string, optional — `created_at` (default) or `published_at`
- order: string, optional — `asc` or `desc` (default `desc`); ties are broken by `id` and `NULL` `published_at` values sort last

**Response 200:** `Paginated<PanelVideo>`, where `PanelVideo` is:
- publicId: string
- title: string
- status: string — the panel status label (`draft | processing | published | error`)
- visibility: string — `public` or `unlisted`
- thumbnail: `Thumbnail`
- viewCount: number
- likeCount: number
- commentCount: number
- publishedAt: string | null
- createdAt: string

**Error responses:**
- 400 VALIDATION_ERROR: when a query parameter is out of range or outside its enum (e.g. `pageSize=51`, `status=ready`, `sortBy=title`)
- 401: when the access token is missing or invalid
- 429: when the `videos` throttler limit is exceeded

---

#### PATCH /channels/me (SI-04.12)

Edits the caller's own channel *(per TD-07)*. Only the properties present in the body change; `{}` is a valid no-op. The previous nickname is released immediately and no redirect is kept.

**Request headers:**
- Authorization: Bearer <access token>
- Content-Type: application/json

**Request body:**
- nickname: string, optional — trimmed and lower-cased before validation, 3 to 50 characters from `[a-z0-9_]` (same allowlist as Phase 02, per phase-02-auth/TD-10)
- name: string, optional — trimmed, 1 to 50 characters
- description: string | null, optional — at most 1,000 characters (plan-level limit); `null` clears it

**Response 200:** `ChannelDetail` — `{ nickname: string, name: string, description: string | null, createdAt: string, updatedAt: string }`.

**Error responses:**
- 400 VALIDATION_ERROR: when a property fails validation (nickname with characters outside `[a-z0-9_]` or outside 3–50 characters, empty or 51+ character `name`, `description` over 1,000 characters, unknown property such as `user_id`)
- 401: when the access token is missing or invalid
- 404 CHANNEL_NOT_FOUND: when the authenticated user has no channel
- 409 NICKNAME_ALREADY_TAKEN: when the nickname belongs to another channel (a unique violation raised by a concurrent change is mapped to the same error); sending the channel's own current nickname is not a conflict
- 429: when the `videos` throttler limit is exceeded

---

#### GET /channels/:nickname (SI-04.13)

The public channel page header *(per TD-08)*. Anonymous. `:nickname` is matched exactly against the stored lower-case nickname.

**Response 200:** `ChannelDetail`.

**Error responses:**
- 404 CHANNEL_NOT_FOUND: when no channel has that nickname
- 429: when the `videos` throttler limit is exceeded

---

#### GET /channels/:nickname/videos (SI-04.14)

The public video list of a channel *(per TD-06, TD-08, TD-04)*. Anonymous. Returns only videos matching the public predicate (`published_at IS NOT NULL AND visibility = 'public' AND status = 'ready'`), ordered by `published_at` descending then `id`; `unlisted` and unpublished videos never appear.

**Request query parameters:**
- page: integer, optional — ≥ 1, default 1
- pageSize: integer, optional — 1 to 50, default 20

**Response 200:** `Paginated<PublicVideo>`, where `PublicVideo` is:
- publicId: string
- title: string
- thumbnail: `Thumbnail`
- durationSeconds: number | null
- viewCount: number
- publishedAt: string

**Error responses:**
- 400 VALIDATION_ERROR: when `page` or `pageSize` is out of range
- 404 CHANNEL_NOT_FOUND: when no channel has that nickname
- 429: when the `videos` throttler limit is exceeded

---

#### Validation Rules — Phase 04 endpoints

- `title`: optional string, trimmed, 1 to 255 characters
- `description` (video): optional string or `null`, at most 5,000 characters
- `categoryId`: optional uuid or `null`; existence in `categories` is a business rule raised as `CATEGORY_NOT_FOUND`
- `visibility`: optional, one of `public`, `unlisted`
- `page` / `pageSize`: integers; `page` ≥ 1, `pageSize` 1 to 50; both optional with defaults 1 and 20
- `status` (panel filter): one of `draft`, `processing`, `published`, `error`; `sortBy`: `created_at` or `published_at`; `order`: `asc` or `desc`
- `nickname`: optional, trimmed and lower-cased, matches `^[a-z0-9_]{3,50}$`; uniqueness is a business rule raised as `NICKNAME_ALREADY_TAKEN`
- channel `name`: optional, trimmed, 1 to 50 characters; channel `description`: optional string or `null`, at most 1,000 characters
- thumbnail `file`: required, maximum 2,097,152 bytes, detected type `image/jpeg`, `image/png` or `image/webp` *(per TD-03 revision)*
- The global `ValidationPipe` applies; unknown properties are rejected *(inherited from phase-02-auth/TD-06)*

### Authorization Matrix

Access rule of Phase 04 *(per phase-04-gerenciamento-videos-canal/TD-08)*: anonymous access is limited to the category list, the public channel page and its list of published `public` videos. Video detail, stream and download stay owner-only until Phase 05 *(phase-03-videos/TD-12 remains valid for the data path)*. Every video-editing, publication, thumbnail and panel route is restricted to the owner — the user whose channel (`channels.user_id`) owns the video — and answers `404 VIDEO_NOT_FOUND` (not `403`) to any other authenticated user, so the existence of other users' videos is not disclosed *(same choice as Phase 03)*. `PATCH /channels/me` acts only on the caller's own channel; there is no route that edits another user's channel.

| Endpoint | Anonymous | Authenticated | Owner |
|----------|-----------|---------------|-------|
| GET /categories | ✓ | ✓ | ✓ |
| GET /channels/:nickname | ✓ | ✓ | ✓ |
| GET /channels/:nickname/videos | ✓ (published `public` videos only) | ✓ (same) | ✓ (same — unlisted and drafts stay in the panel) |
| PATCH /channels/me | ✗ (401) | ✓ (own channel only) | ✓ |
| GET /videos (panel) | ✗ (401) | ✓ (own videos only) | ✓ |
| GET /videos/:publicId | ✗ (401) | ✗ (404) | ✓ |
| PATCH /videos/:publicId | ✗ (401) | ✗ (404) | ✓ |
| POST /videos/:publicId/publish | ✗ (401) | ✗ (404) | ✓ |
| POST /videos/:publicId/unpublish | ✗ (401) | ✗ (404) | ✓ |
| PUT /videos/:publicId/thumbnail | ✗ (401) | ✗ (404) | ✓ |

Ownership is checked in `VideosService.findOwnedVideo` (video → channel → `user_id` equals the JWT `sub`), reused from Phase 03 — not in a guard — so the rule is unit-testable with a mocked repository and integration-testable against the real database. The panel query filters by the caller's channel in SQL, so it cannot return another user's rows.

### Error Catalog

Response shape `{ statusCode, error, message }` is inherited from phase-02-auth/TD-07 (`DomainException` + `DomainExceptionFilter`); each new code below is a new `DomainException` subclass in `src/common/exceptions/domain.exception.ts` (created in SI-04.4). Codes already defined in Phase 03 are listed only where Phase 04 adds a trigger.

| errorCode | HTTP | Trigger |
|-----------|------|---------|
| CATEGORY_NOT_FOUND | 400 | `PATCH /videos/:publicId` carries a `categoryId` that is a valid uuid but matches no category |
| VIDEO_CATEGORY_REQUIRED | 422 | Publishing a video without a category, or `PATCH` clearing `categoryId` on a published video |
| VIDEO_ALREADY_PUBLISHED | 409 | `POST /videos/:publicId/publish` on a video whose `published_at` is already set |
| VIDEO_NOT_PUBLISHED | 409 | `POST /videos/:publicId/unpublish` on a video whose `published_at` is `NULL` |
| NICKNAME_ALREADY_TAKEN | 409 | `PATCH /channels/me` with a nickname that belongs to another channel (including a unique violation from a concurrent change) |
| VIDEO_NOT_READY | 409 | _(Phase 03 code, new trigger)_ `POST /videos/:publicId/publish` while the pipeline `status` is not `ready` |
| VIDEO_NOT_FOUND | 404 | _(Phase 03 code, new triggers)_ `PATCH`, `publish`, `unpublish` and `PUT .../thumbnail` on a video that does not exist or is not owned by the caller |
| CHANNEL_NOT_FOUND | 404 | _(Phase 03 code, new triggers)_ `PATCH /channels/me` for a user without a channel; `GET /channels/:nickname` and `GET /channels/:nickname/videos` for an unknown nickname |
| VALIDATION_ERROR | 400 | Request body or query fails class-validator (existing `ValidationExceptionFilter`) |
| _(no errorCode)_ | 413 | Thumbnail larger than 2 MiB (multer `LIMIT_FILE_SIZE`, mapped by Nest) |
| _(no errorCode)_ | 422 | Thumbnail part missing or detected type not JPEG, PNG or WebP (framework `ParseFilePipe`) |
| _(no errorCode)_ | 429 | `videos` throttler limit exceeded (framework `ThrottlerException`) |

---

### Events/Messages

**Esta fase não cria, altera nem consome mensagens de fila.** Nenhuma rota nova chama `queue.add`, e nenhum processor novo é registrado. A única fila do sistema continua sendo a da Fase 03, descrita abaixo para referência.

#### video-processing / process-video (herdada da Fase 03, sem alteração)

Queue `video-processing` (BullMQ sobre Redis — per `phase-03-videos/TD-01`); job `process-video`; payload `{ "videoId": "uuid" }`.

**Producer:** `VideosService.completeUpload` (Fase 03), com `jobId` estável `process-video:{videoId}`
**Consumer:** `VideoProcessor`, no serviço `worker` do Compose (Fase 03)
**Contrato completo:** `docs/phases/phase-03-videos/phase-03-videos.md`, `### Events/Messages`

#### Interação das rotas da Fase 04 com esse fluxo

| Rota da Fase 04 | Relação com o job | Garantia |
|-----------------|-------------------|----------|
| `POST /videos/:publicId/publish` | Só publica vídeo `ready`, ou seja, depois que o worker concluiu o job; antes disso responde `409 VIDEO_NOT_READY` | `VideosService.publishVideo` |
| `PATCH /videos/:publicId`, `PUT /videos/:publicId/thumbnail` | Não enfileiram nada; gravam só colunas da Fase 04 (`custom_thumbnail_key` e campos de informação), nunca `thumbnail_key`, `status` ou `duration` | O worker continua dono da thumbnail gerada e dos metadados |
| Reprocessamento pelo worker de um vídeo já publicado | Não pode deixar `published_at` preenchido com status diferente de `ready` | CHECK `CHK_videos_published_requires_ready` na migration `AddVideoManagementColumns` |

---

<!-- phase-a-complete -->

## Dependency Map

```
SI-04.1 (root — @types/multer, constantes, paginação)
├── SI-04.9 — depends on SI-04.1 + SI-04.4 (constantes de thumbnail e VideoDetail)
└── SI-04.10 — depends on SI-04.1 + SI-04.4 (paginação e resolveThumbnail)
    └── SI-04.11 — depends on SI-04.10 (rota do painel)
SI-04.2 (root — Category, migration, seed)
├── SI-04.3 — depends on SI-04.2 (FK de Video para categories)
│   └── SI-04.4 — depends on SI-04.3 (exceções e VideoDetail com as colunas novas)
│       ├── SI-04.6 — depends on SI-04.4 (edição parcial)
│       │   └── SI-04.7 — depends on SI-04.6 (publicar reaproveita o fluxo de edição)
│       │       └── SI-04.8 — depends on SI-04.7 (despublicar parte de um vídeo publicado)
│       ├── SI-04.9 — depends on SI-04.1 + SI-04.4
│       ├── SI-04.10 — depends on SI-04.1 + SI-04.4
│       └── SI-04.12 — depends on SI-04.4 (NicknameAlreadyTakenException)
│           └── SI-04.13 — depends on SI-04.12 (ChannelsController e ChannelDetailDto)
│               └── SI-04.14 — depends on SI-04.13 + SI-04.10 + SI-04.8 (lista pública exige publicar e despublicar)
└── SI-04.5 — depends on SI-04.2 (lista de categorias)
SI-04.15 — depends on SI-04.5 + SI-04.9 + SI-04.11 + SI-04.14 (fluxo completo e documentação)
```

Ordem linear sugerida: SI-04.1, SI-04.2 (paralelos) → SI-04.3 → SI-04.4 → SI-04.5, SI-04.6, SI-04.9, SI-04.10, SI-04.12 → SI-04.7 → SI-04.8, SI-04.11, SI-04.13 → SI-04.14 → SI-04.15

---

## Deliverables

- [ ] SI-04.1 — Infra: dependência de tipos, constantes e paginação compartilhada
- [ ] SI-04.2 — Entidade Category, migration e seed
- [ ] SI-04.3 — Colunas de publicação, categoria, thumbnail customizada e contadores em Video
- [ ] SI-04.4 — Fundação: exceções do Error Catalog e representação VideoDetail
- [ ] SI-04.5 — Endpoint GET /categories: lista de categorias
- [ ] SI-04.6 — Endpoint PATCH /videos/:publicId: editar informações do vídeo
- [ ] SI-04.7 — Endpoint POST /videos/:publicId/publish: publicar vídeo
- [ ] SI-04.8 — Endpoint POST /videos/:publicId/unpublish: despublicar vídeo
- [ ] SI-04.9 — Endpoint PUT /videos/:publicId/thumbnail: thumbnail customizada
- [ ] SI-04.10 — Painel: consulta paginada do canal com status derivado
- [ ] SI-04.11 — Endpoint GET /videos: painel de gerenciamento do canal
- [ ] SI-04.12 — Endpoint PATCH /channels/me: editar nickname, nome e descrição do canal
- [ ] SI-04.13 — Endpoint GET /channels/:nickname: página pública do canal
- [ ] SI-04.14 — Endpoint GET /channels/:nickname/videos: lista pública de vídeos do canal
- [ ] SI-04.15 — Fluxo ponta a ponta, OpenAPI e documentação

**Full test suites:**

- [ ] Testes unitários e de integração passam (`cd nestjs-project && npm test` e `npm run test:integration`)
- [ ] Testes E2E passam (`cd nestjs-project && npm run test:e2e`)
- [ ] Compilação sem erros (`cd nestjs-project && npx tsc --noEmit`)
- [ ] Lint sem erros (`cd nestjs-project && npm run lint`)
- [ ] Projeto compila (`cd nestjs-project && npm run build`)
