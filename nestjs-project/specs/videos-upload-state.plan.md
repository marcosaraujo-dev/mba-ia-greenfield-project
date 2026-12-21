---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.4.3
target_file: nestjs-project/test/videos-upload-state.e2e-spec.ts
---

# GET /videos/:publicId/upload Test Plan

## Application Overview

Informa as partes já presentes no storage para retomar um upload interrompido.

## Test Scenarios

### 1. GET /videos/:publicId/upload

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. estado-sem-partes

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Iniciar upload e chamar GET /videos/:publicId/upload
    - expect: HTTP 200 com uploadedParts [] e status 'draft'

#### 1.2. estado-com-parte-enviada

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Obter URL de part-urls, enviar a parte 1 por PUT e chamar GET /videos/:publicId/upload
    - expect: HTTP 200 com uploadedParts [{ partNumber: 1, size: <bytes enviados> }]

#### 1.3. nao-dono-ou-inexistente

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET com token de outro usuário
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'
  2. GET com publicId inexistente
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'

#### 1.4. fora-de-draft

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Marcar o vídeo como processing e chamar GET
    - expect: HTTP 409 com errorCode 'VIDEO_UPLOAD_NOT_ACTIVE'

#### 1.5. sem-token

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET sem token
    - expect: HTTP 401

