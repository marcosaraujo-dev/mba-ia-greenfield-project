---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.7.1
target_file: nestjs-project/test/videos-get.e2e-spec.ts
---

# GET /videos/:publicId Test Plan

## Application Overview

Devolve metadados e status do vídeo, com URL presignada do thumbnail quando existir.

## Test Scenarios

### 1. GET /videos/:publicId

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. video-draft

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET de um vídeo draft
    - expect: HTTP 200 com status 'draft', durationSeconds null, thumbnail null e sizeBytes numérico

#### 1.2. video-ready

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET de um vídeo ready com thumbnail
    - expect: HTTP 200 com durationSeconds, width, height, videoCodec, audioCodec, bitRate e thumbnail.expiresAt cerca de 3600 s à frente
  2. GET em thumbnail.url
    - expect: HTTP 200 com Content-Type image/jpeg

#### 1.3. video-com-erro

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET de um vídeo error
    - expect: HTTP 200 com errorReason preenchido

#### 1.4. nao-dono-inexistente-e-sem-token

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET com token de outro usuário e com publicId inexistente
    - expect: HTTP 404 com o mesmo corpo 'VIDEO_NOT_FOUND' nos dois casos
  2. GET sem token
    - expect: HTTP 401

