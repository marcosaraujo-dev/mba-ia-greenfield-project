---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.7.3
target_file: nestjs-project/test/videos-download.e2e-spec.ts
---

# GET /videos/:publicId/download Test Plan

## Application Overview

Devolve URL presignada que força Content-Disposition attachment com o nome original.

## Test Scenarios

### 1. GET /videos/:publicId/download

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. download-ready

**Covers AC:** #1, #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET /download de um vídeo ready
    - expect: HTTP 200 com { url, expiresAt }
  2. GET na url
    - expect: Content-Disposition 'attachment' com o original_filename e corpo com o tamanho de size_bytes

#### 1.2. nome-com-acento-e-aspas

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET /download de vídeo com original_filename contendo acento e aspas, depois GET na url
    - expect: cabeçalho Content-Disposition válido (filename ASCII e filename*=UTF-8''), resposta íntegra

#### 1.3. nao-pronto-nao-dono-e-sem-token

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET /download de vídeo fora de ready
    - expect: HTTP 409 com errorCode 'VIDEO_NOT_READY'
  2. GET com token de outro usuário
    - expect: HTTP 404
  3. GET sem token
    - expect: HTTP 401

