# phase-04-gerenciamento-videos-canal — Progress

**Status:** completed
**SIs:** 15/15 completed

### SI-04.1 — Infra: dependência de tipos, constantes e paginação compartilhada
- **Status:** completed
- **Tests:** 4 passing (pagination.util.spec); tsc 0, build e eslint limpos
- **Observations:**
  - `@types/multer` ^2.3.0 instalado como devDependency. O `tsconfig.json` restringe `types` a `["jest", "node"]`, então o pacote não era incluído sozinho: adicionei `"multer"` a `types` e só então `Express.Multer.File` passou a resolver (verificado com arquivo temporário, removido). Alteração fora da lista de ações do plano, necessária ao critério de aceite.
  - TaskCreate/TaskUpdate indisponíveis neste ambiente; o acompanhamento fica só neste arquivo.
  - `PaginationQueryDto` define os padrões (página 1, pageSize 20, máximo 50) em constantes exportadas.

### SI-04.2 — Entidade Category, migration e seed
- **Status:** completed
- **Tests:** 10 passing (category.entity 4, categories.seed 3, migrations 3); regressão video/channel entity 13 passing
- **Observations:**
  - Migration gerada por `migration:generate` (1797891592319-CreateCategories) e formatada com prettier; `migration:revert` e `migration:run` verificados no CLI; `npm run seed` rodado duas vezes deixa 10 linhas.
  - `migrations.integration-spec.ts` passou a cobrir 4 migrations e 6 tabelas; o teste de reversão agora desfaz CreateCategories e, em seguida, CreateVideos.
  - `Category` ainda não tem o lado `OneToMany` para `Video`; entra no SI-04.3 junto com `Video.category`.
  - `cleanAllTables` agora exige a tabela `categories` no banco; suites com `synchronize: true` que não listam `Category` dependem do banco já migrado (`npm run migration:run`).

### SI-04.3 — Colunas de publicação, categoria, thumbnail customizada e contadores em Video
- **Status:** completed
- **Tests:** 25 passing (video.entity 13 incl. 7 novos, migrations 6 incl. reversão e preservação de dados, categories.seed 3 + entity já cobertos)
- **Observations:**
  - Migration `1797897327710-AddVideoManagementColumns` gerada por `migration:generate`; SQL conferido: colunas novas com `DEFAULT 'public'`/`'0'` preservam linhas existentes (testado com vídeo legado inserido antes de reaplicar).
  - `Category` entrou em `ALL_ENTITIES` do spec de `Video` (a FK exige a tabela); `seedVideo` aceita título, descrição, categoria, visibilidade, publicação, thumbnail customizada e contadores.
  - O teste de migrations agora desfaz AddVideoManagementColumns, reaplica sobre dados, e desfaz AddVideoManagementColumns + CreateCategories antes do teste de reversão de CreateVideos.

### SI-04.4 — Fundação: exceções do Error Catalog e representação VideoDetail
- **Status:** completed
- **Tests:** unit suite completa 24 suites / 152 passing (inclui domain.exception.spec 5, videos.service.spec resolveThumbnail 3); e2e videos-get 7 passing
- **Observations:**
  - `resolveThumbnail` ficou público em `VideosService` para o painel (SI-04.10) e as rotas públicas reutilizarem.
  - A relação `Video.category` exige `Category` no metadata: adicionei `Category` às listas `ALL_ENTITIES` de 13 specs existentes e ao `forFeature` de `WorkerModule`. Sem isso os specs de módulo e integração quebravam.
  - Execução de integração das suites alteradas não foi repetida por completo neste SI; será coberta na verificação final.

### SI-04.5 — Endpoint GET /categories
- **Status:** completed
- **Tests:** 7 passing (service integration 2, module spec 1, entity 4 já existentes) + e2e categories-list 4 passing
- **Observations:**
  - CategoriesModule registrado em AppModule; throttler global fica em AuthModule, então o controller só usa @SkipThrottle({ default: true }) como o VideosController.
  - Teste modulo-inicializa do spec é coberto pelo createE2eApp (AppModule completo) e pelo categories.module.spec.

### SI-04.6 — Endpoint PATCH /videos/:publicId
- **Status:** completed
- **Tests:** unit videos.service.spec 68 total (updateVideo 7), integration 13 total, e2e videos-update 11 passing
- **Observations:**
  - UpdateVideoDto usa @ValidateIf (não @IsOptional) para que title/visibility nulos sejam rejeitados e só description/categoryId aceitem null.
  - VideosService ganhou o repositório Category como último parâmetro do construtor (specs unit e integration ajustados).

### SI-04.7 — Endpoint POST /videos/:publicId/publish
- **Status:** completed
- **Tests:** unit publishVideo 6 + integration + e2e videos-publish 7 passing
- **Observations:**
  - Ordem das pré-condições conforme o plano: VIDEO_NOT_READY, VIDEO_ALREADY_PUBLISHED, VIDEO_CATEGORY_REQUIRED (teste unit confere a precedência).

### SI-04.8 — Endpoint POST /videos/:publicId/unpublish
- **Status:** completed
- **Tests:** unit unpublishVideo 2 + integration + e2e videos-unpublish 4 passing
- **Observations:**
  - none

### SI-04.9 — Endpoint PUT /videos/:publicId/thumbnail
- **Status:** completed
- **Tests:** unit: videos.service.spec 78 total (replaceThumbnail 8), image-type.util.spec 2, thumbnail-file.validator.spec 3; integration 14 total (MinIO real); e2e videos-thumbnail 6 passing
- **Observations:**
  - DESVIO DO PLANO: o Nest instalado (11.1.16) não tem a opção overrideMimeType e o FileTypeValidator embutido carrega file-type (ESM), que falha sob o Jest (CJS) devolvendo 422 para PNG válido. Troquei por ThumbnailFileValidator próprio + detectImageType (magic number JPEG/PNG/WebP) e o service deriva Content-Type e extensão dos bytes, nunca do cliente. THUMBNAIL_FILE_TYPE foi removida de videos.constants (sem uso).
  - O limite de 2 MiB continua em FileInterceptor limits.fileSize (413) e MaxFileSizeValidator.

### SI-04.10 — Painel: consulta paginada do canal com status derivado
- **Status:** completed
- **Tests:** unit toPanelStatus 7 + listOwnVideos 2 (videos.service.spec 85 total); integration 19 total (paginação, filtros, NULLS LAST, isolamento no banco real)
- **Observations:**
  - listOwnVideos usa QueryBuilder com offset/limit (sem joins) e getCount separado; sortBy/order vêm de whitelist do DTO.

### SI-04.11 — Endpoint GET /videos (painel)
- **Status:** completed
- **Tests:** e2e videos-panel 9 passing
- **Observations:**
  - Handler GET /videos declarado antes de GET :publicId; schema Swagger genérico Paginated<PanelVideoDto> via getSchemaPath.

### SI-04.12 — Endpoint PATCH /channels/me
- **Status:** completed
- **Tests:** unit channels.service.spec 13 total (updateChannel 7 + findEntityByNickname); integration channels.service 28 total (inclui updateChannel); e2e channels-update 13 passing
- **Observations:**
  - ChannelsService continua recebendo só DataSource; usa dataSource.getRepository(Channel).
  - ChannelsModule agora importa VideosModule e declara ChannelsController; AppModule importa ChannelsModule; os specs de compilação de módulos (users/auth/channels) continuam verdes.

### SI-04.13 — Endpoint GET /channels/:nickname
- **Status:** completed
- **Tests:** integration findByNickname (3 casos, incluindo maiúsculas) + e2e channels-get 4 passing
- **Observations:**
  - none

### SI-04.14 — Endpoint GET /channels/:nickname/videos
- **Status:** completed
- **Tests:** integration listPublicVideos 3 + unit findEntityByNickname + e2e channels-videos 7 passing
- **Observations:**
  - PublicVideoDto expõe publicId, title, thumbnail, durationSeconds, viewCount, publishedAt; status/visibility/errorReason ficam de fora.

### SI-04.15 — Fluxo ponta a ponta, OpenAPI e documentação
- **Status:** completed
- **Tests:** e2e videos-management 2 passing; openapi-export integration 14 passing; suítes completas: unit 199, integration 164 (20 suítes), e2e 156 (22 suítes); tsc 0; eslint 0 avisos; build ok
- **Observations:**
  - openapi.json regenerado duas vezes sem diff
  - Docs atualizados no mesmo ciclo: api.http, README, nestjs-project/CLAUDE.md

