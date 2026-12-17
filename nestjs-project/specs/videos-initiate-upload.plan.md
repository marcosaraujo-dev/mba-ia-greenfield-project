---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.4.2
target_file: nestjs-project/test/videos-initiate-upload.e2e-spec.ts
---

# POST /videos Test Plan

## Application Overview

Inicia um upload: cria o vídeo `draft` no canal do usuário, abre o multipart no storage e devolve o plano de upload.

## Test Scenarios

### 1. POST /videos

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. iniciar-upload-feliz

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST /videos com { filename: 'aula.mp4', contentType: 'video/mp4', sizeBytes: 150000000 } autenticado
    - expect: HTTP 201 com publicId de 11 caracteres, status 'draft', partSize 67108864 e totalParts 3
  2. Consultar a linha em videos
    - expect: title 'aula', storage_key 'videos/{id}/original', upload_id preenchido e channel_id do usuário

#### 1.2. limite-de-tamanho

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST /videos com sizeBytes 10737418241
    - expect: HTTP 413 com errorCode 'VIDEO_FILE_TOO_LARGE'
  2. POST /videos com sizeBytes 10737418240
    - expect: HTTP 201 com totalParts 160

#### 1.3. validacao-do-corpo

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST /videos com contentType 'image/png'
    - expect: HTTP 400 com errorCode 'VALIDATION_ERROR'
  2. POST /videos com sizeBytes 0
    - expect: HTTP 400 com errorCode 'VALIDATION_ERROR'
  3. POST /videos com propriedade desconhecida no corpo
    - expect: HTTP 400 com errorCode 'VALIDATION_ERROR'

#### 1.4. autenticacao-e-canal

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST /videos sem token
    - expect: HTTP 401
  2. POST /videos com usuário sem canal
    - expect: HTTP 404 com errorCode 'CHANNEL_NOT_FOUND'

#### 1.5. falha-do-multipart-sem-orfao

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Fazer o StorageService.createMultipartUpload falhar (overrideProvider) e chamar POST /videos
    - expect: resposta de erro do storage propagada
  2. Contar linhas em videos
    - expect: nenhum vídeo draft órfão

#### 1.6. rate-limit

**Covers AC:** #7
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Enviar 61 requisições às rotas /videos em 60 s
    - expect: a 61ª retorna HTTP 429

