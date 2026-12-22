---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.6
target_file: nestjs-project/test/videos-update.e2e-spec.ts
---

# PATCH /videos/:publicId Test Plan

## Application Overview

Edição parcial de título, descrição, categoria e visibilidade pelo dono.

## Test Scenarios

### 1. PATCH /videos/:publicId

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. atualizacao-completa

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH pelo dono com title, description, categoryId existente e visibility 'unlisted'
    - expect: HTTP 200 com os quatro valores no VideoDetail e persistidos no banco

#### 1.2. atualizacao-parcial

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com apenas { title: 'Novo' }
    - expect: HTTP 200; só o título muda; description, categoryId e visibility permanecem

#### 1.3. limpar-e-corpo-vazio

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com { description: null }
    - expect: HTTP 200 e description nula
  2. PATCH com {}
    - expect: HTTP 200 sem nenhuma alteração

#### 1.4. categoria-inexistente

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com categoryId uuid válido sem categoria correspondente
    - expect: HTTP 400 com errorCode 'CATEGORY_NOT_FOUND'

#### 1.5. categoria-nula

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH { categoryId: null } em vídeo publicado
    - expect: HTTP 422 com errorCode 'VIDEO_CATEGORY_REQUIRED'
  2. PATCH { categoryId: null } em vídeo não publicado
    - expect: HTTP 200 com categoryId nulo

#### 1.6. validacao

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com title vazio, title de 256 caracteres, visibility 'private' e propriedade desconhecida ('status', 'publishedAt')
    - expect: cada caso retorna HTTP 400 com errorCode 'VALIDATION_ERROR'

#### 1.7. nao-dono-e-sem-token

**Covers AC:** #7
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com token de outro usuário e com publicId inexistente
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'
  2. PATCH sem token
    - expect: HTTP 401

