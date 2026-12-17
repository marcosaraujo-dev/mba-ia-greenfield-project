# phase-03-videos — Progress

**Status:** completed
**SIs:** 15/15 completed

### SI-03.1 — Infra
- **Status:** completed
- **Tests:** 11 passing (src/config)
- **Observations:**
  - MinIO fixado em `pgsty/minio:RELEASE.2026-08-04T00-00-00Z` (TD-04); credenciais de dev `streamtube`/`streamtube-secret` em `compose.yaml` e `.env.example`; `.env` local (ignorado pelo git) também recebeu as variáveis.
  - `redis:7-alpine` sem tag dedicada na decisão; `ffmpeg`/`ffprobe` 5.1.9 confirmados no container; `docker compose ps` mostra redis e minio `healthy`.
  - `STORAGE_REGION` e `REDIS_*` com defaults; os testes preexistentes de env passaram a incluir as variáveis de storage obrigatórias.

### SI-03.2 — Entidade Video e migration
- **Status:** completed
- **Tests:** 14 passing nas suítes da SI (video.entity 8, bigint.transformer 4, migrations 2); suítes de auth/channels/users/common: 131 passing na rodada completa
- **Observations:**
  - `Channel.videos` exige `Video` registrada em todo DataSource que carrega `Channel`: adicionei `Video` ao `ALL_ENTITIES` de 11 specs existentes e criei um `VideosModule` mínimo (`TypeOrmModule.forFeature([Video])`) importado no `AppModule`, para o `autoLoadEntities`. A SI-03.4.1 estende esse módulo.
  - `migrations.integration-spec.ts`: o `beforeAll` dropava tabelas em `Promise.all` e passou a dar deadlock com a FK `videos → channels`; agora dropa em sequência, filhas primeiro. Asserções ajustadas para 3 migrations/5 tabelas; o teste de revert verifica `videos` e o enum `video_status`.
  - Migration `1797445520668-CreateVideos` gerada via CLI; `migration:revert` e `migration:run` verificados no banco de desenvolvimento.
  - O Prettier do container converteu CRLF→LF em arquivos que eu não edito; restaurei-os com `git checkout` (só EOL) e devolvi os meus ao CRLF.

### SI-03.3 — StorageModule
- **Status:** completed
- **Tests:** 9 passing (storage.service.integration-spec 8, storage.module.spec 1)
- **Observations:**
  - Testes de integração usam MinIO real; as URLs presignadas assinam o host público (localhost:9000), inalcançável do container, então o helper conecta no endpoint interno preservando o header Host assinado.
  - O teste de ensureBucket cria o bucket `test-bucket-<timestamp>` no MinIO de dev e não o remove (resíduo pequeno).

### SI-03.4.1 — Fundação do upload
- **Status:** completed
- **Tests:** 15 passing em src/videos+auth.module.spec; e2e 52/52 (auth, app, swagger)
- **Observations:**
  - `test/jest-e2e.json` ganhou `testTimeout: 30000`: o boot do AppModule (com Storage) passou de 5 s e estourava o timeout padrão dos `beforeAll`.
  - `auth.module.spec.ts` agora carrega `videosConfig` (o throttler `videos` lê a config).
  - A asserção de 429 em auth já existia em `test/auth.e2e-spec.ts` e continua passando.

### SI-03.4.2 — POST /videos
- **Status:** completed
- **Tests:** 6 unit/integration (service) + 6 e2e passing; videos.service.spec 12, integration 2, e2e 6
- **Observations:** 
  - Extraído isPgUniqueViolationOnColumn para src/common/database/pg-errors.util.ts.
  - Criado helper src/test/e2e-app.ts (createE2eApp, registerConfirmAndLogin) reutilizado pelos e2e de vídeos.
  - O corpo de erro usa o campo `error` com o código (não `errorCode`) — formato herdado do DomainExceptionFilter.
  - VideosModule agora registra ConfigModule.forFeature(videosConfig).

### SI-03.4.3 — GET upload
- **Status:** completed
- **Tests:** unit+integration em videos.service (spec 12→27 total, integration 4); e2e videos-upload-state 5 passing
- **Observations:** 
  - Helpers compartilhados: src/test/e2e-app.ts (resetE2eState, initiateUpload) e src/test/presigned-http.ts (PUT em URL presignada preservando o Host assinado).

### SI-03.4.4 — POST part-urls
- **Status:** completed
- **Tests:** unit+integration em videos.service; e2e videos-part-urls 4 passing
- **Observations:** none

### SI-03.4.5 — DELETE upload
- **Status:** completed
- **Tests:** unit+integration em videos.service; e2e videos-abort-upload 3 passing; src/videos+storage 51 passing
- **Observations:** 
  - abortUpload trata NoSuchUpload como já abortado (isNoSuchUpload exportado de storage.service.ts).

### SI-03.5 — POST complete
- **Status:** completed
- **Tests:** videos.service spec 27→34 unit, integration +2; queue.module 1; e2e videos-complete-upload 6 passing; src/videos+queue 52 passing
- **Observations:** 
  - DESVIO DO PLANO: o jobId passou de `process-video:{videoId}` para `process-video-{videoId}` — o BullMQ rejeita ':' em ids customizados ("Custom Id cannot contain :"). Constante em video-processing.constants.ts.
  - @nestjs/bullmq 12 é ESM-only: adicionado transformIgnorePatterns (package.json e test/jest-e2e.json) para o Jest transpilar @nestjs/bullmq e @nestjs/bull-shared.
  - bullmq 6 exige `ioredis` explícito (instalado, ^5.11.1); o QueueModule constrói o cliente IORedis (maxRetriesPerRequest null) e o passa como `connection`, encerrando-o no shutdown.
  - O enqueue tem timeout de 5 s (Promise.race), pois sem Redis o add() ficaria pendurado em vez de falhar com 503.

### SI-03.6.1 — Mídia
- **Status:** completed
- **Tests:** 8 passing (media-probe 4, thumbnail 3, media.module 1)
- **Observations:** none

### SI-03.6.2 — Worker
- **Status:** completed
- **Tests:** video.processor.spec 11, video.processor.integration-spec 5 (PostgreSQL+MinIO+ffmpeg reais), worker.module.spec 1
- **Observations:** 
  - Verificado com o serviço Compose real: `docker compose up -d worker` sobe `node dist/worker`, e um e2e só com a API no processo de teste levou o vídeo a ready consumido pelo container (teste temporário, removido).
  - SIGTERM: o processo encerra via shutdown hook do Nest (exit 143, padrão do Nest ao re-emitir o sinal), sem travar.
  - AppModule e WorkerModule compartilham AppConfigModule (src/config/app-config.module.ts) e DatabaseModule (src/database/database.module.ts). O WorkerModule registra todas as entidades via forFeature porque o autoLoadEntities só carrega as registradas e Video referencia Channel/User.
  - O serviço worker do compose.yaml usa a mesma imagem/volume do nestjs-api e depende de db, redis e minio saudáveis; o .env é lido do volume (sem env_file).

### SI-03.7.1 — GET video
- **Status:** completed
- **Tests:** unit+integration em videos.service; e2e videos-get 4 passing
- **Observations:** 
  - Helper seedVideo em src/test/e2e-app.ts insere vídeos draft/ready/error direto no banco (e objetos no MinIO) para os e2e de leitura.

### SI-03.7.2 — GET stream
- **Status:** completed
- **Tests:** unit+integration em videos.service; e2e videos-stream 3 passing
- **Observations:** none

### SI-03.7.3 — GET download
- **Status:** completed
- **Tests:** content-disposition.util.spec 5; unit+integration em videos.service; e2e videos-download 3 passing; src/videos 69 passing
- **Observations:** 
  - StorageService.getPresignedGetUrl agora recebe o header Content-Disposition já montado (buildAttachmentDisposition) em vez do nome do arquivo; teste de integração do storage ajustado.

### SI-03.8 — E2E, OpenAPI e docs
- **Status:** completed
- **Tests:** e2e videos-pipeline 1 passing (API + WorkerModule reais); openapi-export.integration-spec +3 (12 total)
- **Observations:** 
  - openapi.json regenerado (7 paths /videos) e segunda execução de openapi:export idêntica.
  - @ApiBearerAuth do VideosController usa o nome 'access-token' (mesmo esquema de segurança do AuthController).
  - api.http e README.md atualizados (README tinha apenas o texto padrão do Nest; adicionada a seção da Fase 03).
  - O e2e de pipeline reduz VIDEO_PART_SIZE_BYTES para 5 MiB (mínimo do S3) para gerar mais de uma parte com um MP4 de ~10 MiB.
