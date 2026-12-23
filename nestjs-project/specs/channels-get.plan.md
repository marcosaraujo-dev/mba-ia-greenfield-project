---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.13
target_file: nestjs-project/test/channels-get.e2e-spec.ts
---

# GET /channels/:nickname Test Plan

## Application Overview

Cabeçalho público do canal, sem login.

## Test Scenarios

### 1. GET /channels/:nickname

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. canal-publico

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /channels/:nickname sem token
    - expect: HTTP 200 com nickname, name, description, createdAt e updatedAt

#### 1.2. sem-dados-internos

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /channels/:nickname
    - expect: o corpo não contém id, user_id nem dados do usuário

#### 1.3. nao-encontrado

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /channels/inexistente
    - expect: HTTP 404 com errorCode 'CHANNEL_NOT_FOUND'

#### 1.4. apos-troca-de-nickname

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH /channels/me troca o nickname e GET com o novo e com o antigo
    - expect: novo retorna HTTP 200; antigo retorna HTTP 404 com errorCode 'CHANNEL_NOT_FOUND'

