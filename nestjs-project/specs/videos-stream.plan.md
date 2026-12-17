---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.7.2
target_file: nestjs-project/test/videos-stream.e2e-spec.ts
---

# GET /videos/:publicId/stream Test Plan

## Application Overview

Devolve URL presignada de leitura para reprodução, com suporte a Range no storage.

## Test Scenarios

### 1. GET /videos/:publicId/stream

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach`; `Test.createTestingModule({ imports: [AppModule] })` com `ValidationPipe` e filtro global de `main.ts` reproduzidos; usuário com canal autenticado via JWT; MinIO e Redis dos serviços Compose.

#### 1.1. stream-ready

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET /stream de um vídeo ready
    - expect: HTTP 200 com JSON { url, expiresAt }, sem redirect 3xx
  2. GET na url com Range: bytes=0-1023
    - expect: HTTP 206 com Content-Range e 1024 bytes

#### 1.2. nao-pronto

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET /stream de vídeo draft, processing e error
    - expect: HTTP 409 com errorCode 'VIDEO_NOT_READY' em cada caso

#### 1.3. nao-dono-e-sem-token

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-16T17:11:40Z

**Steps:**
  1. GET com token de outro usuário
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'
  2. GET sem token
    - expect: HTTP 401

