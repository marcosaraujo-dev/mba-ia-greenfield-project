---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.4.5
target_file: nestjs-project/test/videos-abort-upload.e2e-spec.ts
---

# DELETE /videos/:publicId/upload Test Plan

## Application Overview

Aborta o multipart e remove o rascunho.

## Test Scenarios

### 1. DELETE /videos/:publicId/upload

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. abortar-feliz

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. DELETE /videos/:publicId/upload pelo dono
    - expect: HTTP 204 sem corpo
  2. GET /videos/:publicId/upload do mesmo vídeo
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'; o uploadId não aceita mais partes no storage

#### 1.2. fora-de-draft

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. DELETE em vídeo processing
    - expect: HTTP 409 com errorCode 'VIDEO_UPLOAD_NOT_ACTIVE' e a linha permanece inalterada

#### 1.3. nao-dono-e-sem-token

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. DELETE com token de outro usuário
    - expect: HTTP 404 e a linha permanece
  2. DELETE sem token
    - expect: HTTP 401

