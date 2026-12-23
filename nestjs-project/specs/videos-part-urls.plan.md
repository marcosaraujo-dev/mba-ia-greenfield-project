---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.4.4
target_file: nestjs-project/test/videos-part-urls.e2e-spec.ts
---

# POST /videos/:publicId/upload/part-urls Test Plan

## Application Overview

Assina URLs PUT para as partes pedidas, para envio direto ao storage.

## Test Scenarios

### 1. POST /videos/:publicId/upload/part-urls

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. urls-feliz

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST com { partNumbers: [1, 2] }
    - expect: HTTP 200 com urls de 2 itens e expiresAt ISO 8601 cerca de 3600 s à frente
  2. PUT dos bytes da parte 1 na URL devolvida
    - expect: storage responde 200 e a parte consta em GET /videos/:publicId/upload

#### 1.2. numero-de-parte-invalido

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST com partNumbers maior que totalParts
    - expect: HTTP 400 com errorCode 'VIDEO_INVALID_PART_NUMBER'

#### 1.3. validacao-do-corpo

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST com partNumbers vazio, com 0 e com duplicatas
    - expect: HTTP 400 com errorCode 'VALIDATION_ERROR' em cada caso

#### 1.4. estado-e-autorizacao

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST em vídeo fora de draft
    - expect: HTTP 409 com errorCode 'VIDEO_UPLOAD_NOT_ACTIVE'
  2. POST com token de outro usuário
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'
  3. POST sem token
    - expect: HTTP 401

