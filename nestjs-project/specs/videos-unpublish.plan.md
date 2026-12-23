---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.8
target_file: nestjs-project/test/videos-unpublish.e2e-spec.ts
---

# POST /videos/:publicId/unpublish Test Plan

## Application Overview

Retorno de um vídeo publicado ao rascunho.

## Test Scenarios

### 1. POST /videos/:publicId/unpublish

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. despublicar-feliz

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST unpublish em vídeo publicado pelo dono
    - expect: HTTP 200 com publishedAt nulo; categoryId e visibility mantidos

#### 1.2. republicar

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST unpublish e depois POST publish no mesmo vídeo
    - expect: o segundo retorna HTTP 200 com um novo publishedAt

#### 1.3. nao-publicado

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST unpublish em vídeo não publicado
    - expect: HTTP 409 com errorCode 'VIDEO_NOT_PUBLISHED'

#### 1.4. nao-dono-e-sem-token

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. POST unpublish com token de outro usuário e com publicId inexistente
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'
  2. POST unpublish sem token
    - expect: HTTP 401

