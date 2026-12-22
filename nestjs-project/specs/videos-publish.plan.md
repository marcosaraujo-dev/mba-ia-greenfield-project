---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.7
target_file: nestjs-project/test/videos-publish.e2e-spec.ts
---

# POST /videos/:publicId/publish Test Plan

## Application Overview

Publicação explícita de um vídeo pronto e categorizado.

## Test Scenarios

### 1. POST /videos/:publicId/publish

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. publicar-feliz

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST publish em vídeo ready com categoria pelo dono
    - expect: HTTP 200 com publishedAt em ISO 8601 e visibility inalterada

#### 1.2. nao-pronto

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST publish em vídeos draft, processing e error
    - expect: HTTP 409 com errorCode 'VIDEO_NOT_READY' e published_at continua nulo

#### 1.3. sem-categoria

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST publish em vídeo ready sem categoria
    - expect: HTTP 422 com errorCode 'VIDEO_CATEGORY_REQUIRED'

#### 1.4. ja-publicado

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST publish em vídeo já publicado
    - expect: HTTP 409 com errorCode 'VIDEO_ALREADY_PUBLISHED' e o published_at original não muda

#### 1.5. nao-dono-e-sem-token

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST publish com token de outro usuário e com publicId inexistente
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'
  2. POST publish sem token
    - expect: HTTP 401

