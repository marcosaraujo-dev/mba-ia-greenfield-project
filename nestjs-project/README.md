<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## StreamTube — Vídeos (Fase 03)

Upload direto ao object storage em partes, processamento assíncrono (ffprobe/ffmpeg) e entrega por URLs presignadas.

### Serviços do Compose

| Serviço | Função |
|---|---|
| `db` | PostgreSQL 17 (usuários, canais, vídeos) |
| `redis` | Fila BullMQ `video-processing` |
| `minio` | Object storage S3 (API em `:9000`, console em `:9001`) |
| `worker` | Processo separado que consome a fila e processa os vídeos |
| `nestjs-api` | Container de desenvolvimento da API |

```bash
# infraestrutura (sem subir a API)
docker compose up -d db redis minio mailpit

# worker de processamento (processo próprio; a API não consome a fila)
docker compose up -d worker
```

### Variáveis de ambiente

Ver `.env.example`. Hosts são nomes de serviço do Compose, nunca `localhost` (exceto `STORAGE_PUBLIC_ENDPOINT`, que o navegador acessa).

| Variável | Descrição | Padrão |
|---|---|---|
| `STORAGE_ENDPOINT` | Endpoint interno do MinIO (API e worker) | `http://minio:9000` |
| `STORAGE_PUBLIC_ENDPOINT` | Host usado para assinar as URLs entregues ao cliente | `http://localhost:9000` |
| `STORAGE_REGION` | Região S3 | `us-east-1` |
| `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | Credenciais (apenas desenvolvimento) | `streamtube` / `streamtube-secret` |
| `STORAGE_BUCKET` | Bucket dos vídeos (criado na inicialização se ausente) | `streamtube-videos` |
| `REDIS_HOST` / `REDIS_PORT` | Conexão do Redis | `redis` / `6379` |
| `VIDEO_MAX_SIZE_BYTES` | Tamanho máximo do vídeo | `10737418240` (10 GiB) |
| `VIDEO_PART_SIZE_BYTES` | Tamanho de cada parte (mín. 5 MiB) | `67108864` (64 MiB) |
| `VIDEO_URL_EXPIRATION_SECONDS` | Validade das URLs presignadas | `3600` |
| `VIDEO_THROTTLE_LIMIT` / `VIDEO_THROTTLE_TTL_SECONDS` | Limite das rotas `/videos` por cliente | `60` / `60` |

### Fluxo de upload em partes

1. `POST /videos` cria o rascunho (`draft`) e devolve `publicId`, `partSize` e `totalParts`.
2. `POST /videos/:publicId/upload/part-urls` assina URLs `PUT`; o cliente envia os bytes **direto ao MinIO**.
3. `GET /videos/:publicId/upload` lista as partes já gravadas, permitindo retomar um upload interrompido.
4. `POST /videos/:publicId/upload/complete` confere o tamanho, publica o job `process-video` e move o vídeo para `processing` (`202`).
5. O `worker` extrai metadados, gera o thumbnail e leva o vídeo a `ready` (ou `error` com `errorReason`). Consulte `GET /videos/:publicId`.
6. `GET /videos/:publicId/stream` e `/download` devolvem URLs presignadas; o storage atende `Range` (`206`).
7. `DELETE /videos/:publicId/upload` aborta o upload e remove o rascunho.

Exemplos prontos em `api.http`; o contrato completo está em `openapi.json`.

### Regras de acesso

Nesta fase **todas** as rotas de vídeo exigem autenticação e são restritas ao **dono** (usuário do canal). Vídeo de terceiros ou inexistente responde `404 VIDEO_NOT_FOUND`, sem revelar a existência. Acesso público fica para as fases seguintes.

### Limitações conhecidas

- Não há limpeza automática de uploads abandonados (`draft`); o único caminho é `DELETE /videos/:publicId/upload`.
- URLs presignadas expiram em 1 hora; o cliente deve pedir novas URLs ao retomar ou reproduzir.
- O `jobId` da fila é `process-video-{videoId}` (o BullMQ não aceita `:` em ids customizados).

## StreamTube — Gerenciamento de vídeos e canal (Fase 04)

Edição, publicação e painel dos vídeos do dono, edição do canal e páginas públicas. Contrato completo em `openapi.json`; exemplos em `api.http`.

| Rota | Acesso | Função |
|---|---|---|
| `GET /categories` | público | Categorias do seed |
| `GET /videos` | dono | Painel paginado (`status`, `sortBy`, `order`, `page`, `pageSize`) |
| `PATCH /videos/:publicId` | dono | Título, descrição, categoria e visibilidade |
| `PUT /videos/:publicId/thumbnail` | dono | Thumbnail customizada (multipart, campo `file`) |
| `POST /videos/:publicId/publish` / `unpublish` | dono | Publica / volta a rascunho |
| `PATCH /channels/me` | dono | Nickname, nome e descrição do canal |
| `GET /channels/:nickname` | público | Página do canal |
| `GET /channels/:nickname/videos` | público | Vídeos publicados, `public` e `ready` |

- **Fluxo:** rascunho → editar → (thumbnail) → publicar. Publicar exige vídeo `ready`, categoria e título; despublicar devolve ao rascunho.
- **Visibilidade:** `public` aparece na página do canal; `unlisted` aparece só no painel do dono.
- **Thumbnail:** JPEG, PNG ou WebP, até 2 MiB; o tipo é detectado pelos bytes, não pelo cabeçalho enviado.
- **Paginação:** `page` (padrão 1) e `pageSize` (padrão 20, máximo 50); resposta `{ items, total, page, pageSize }`.
- **Acesso anônimo:** apenas categorias e as páginas públicas do canal; demais rotas exigem token.
- **Categorias:** `docker compose exec nestjs-api npm run seed` (idempotente) popula as 10 categorias; a migração cria a tabela.

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
