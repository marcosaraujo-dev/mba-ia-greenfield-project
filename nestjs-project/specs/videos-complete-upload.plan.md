---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.5
target_file: nestjs-project/test/videos-complete-upload.e2e-spec.ts
---

# POST /videos/:publicId/upload/complete Test Plan

## Application Overview

Conclui o multipart, confere o tamanho, publica o job process-video e move o vídeo para processing.

## Test Scenarios

### 1. POST /videos/:publicId/upload/complete

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. concluir-feliz

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Enviar todas as partes e POST /upload/complete
    - expect: HTTP 202 com { publicId, status: 'processing' }
  2. Consultar linha e fila
    - expect: upload_id nulo e job process-video com { videoId } e jobId 'process-video:{videoId}'

#### 1.2. partes-faltando

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST /upload/complete com partes faltando
    - expect: HTTP 409 com errorCode 'VIDEO_UPLOAD_INCOMPLETE' e vídeo continua draft

#### 1.3. tamanho-divergente

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST /upload/complete com objeto de tamanho diferente de size_bytes
    - expect: HTTP 422 com errorCode 'VIDEO_SIZE_MISMATCH' e vídeo em error com error_reason 'SIZE_MISMATCH'

#### 1.4. fila-indisponivel-e-retentativa

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Tornar a fila indisponível e POST /upload/complete
    - expect: HTTP 503 com errorCode 'VIDEO_ENQUEUE_FAILED' e vídeo continua draft
  2. Restabelecer a fila e repetir a chamada
    - expect: HTTP 202

#### 1.5. idempotencia

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. Repetir POST /upload/complete após sucesso
    - expect: HTTP 409 com errorCode 'VIDEO_UPLOAD_NOT_ACTIVE' e nenhum segundo job criado

#### 1.6. nao-dono-e-sem-token

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. POST com token de outro usuário
    - expect: HTTP 404
  2. POST sem token
    - expect: HTTP 401

