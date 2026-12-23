---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.14
target_file: nestjs-project/test/channels-videos.e2e-spec.ts
---

# GET /channels/:nickname/videos Test Plan

## Application Overview

Lista pública paginada dos vídeos publicados, públicos e prontos de um canal.

## Test Scenarios

### 1. GET /channels/:nickname/videos

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. somente-publicos

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET sem token com vídeos ready publicados públicos de datas diferentes
    - expect: HTTP 200 apenas com eles, do mais recente para o mais antigo

#### 1.2. exclusoes

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET com um vídeo unlisted, um não publicado e um despublicado depois de publicado
    - expect: nenhum deles aparece
  2. publicar de novo o despublicado e repetir o GET
    - expect: o vídeo reaparece

#### 1.3. campos-do-item

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET com um vídeo público
    - expect: item com publicId, title, thumbnail, durationSeconds, viewCount e publishedAt; sem status, visibility nem errorReason

#### 1.4. paginacao

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET com page e pageSize sobre vários vídeos
    - expect: itens paginados e total conta só os vídeos públicos

#### 1.5. validacao-e-nao-encontrado

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET com pageSize=51
    - expect: HTTP 400 com errorCode 'VALIDATION_ERROR'
  2. GET de nickname inexistente
    - expect: HTTP 404 com errorCode 'CHANNEL_NOT_FOUND'

#### 1.6. isolamento-por-canal

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET do canal A com vídeos públicos do canal B existentes
    - expect: nenhum vídeo do canal B aparece

