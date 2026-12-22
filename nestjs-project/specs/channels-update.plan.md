---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.12
target_file: nestjs-project/test/channels-update.e2e-spec.ts
---

# PATCH /channels/me Test Plan

## Application Overview

Edição parcial de nickname, nome e descrição do canal do usuário autenticado.

## Test Scenarios

### 1. PATCH /channels/me

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. atualizacao-completa

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com nickname 'meu_canal', name 'Meu Canal' e description
    - expect: HTTP 200 com os três valores persistidos

#### 1.2. parcial-limpar-e-vazio

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com apenas { name }
    - expect: HTTP 200; só o nome muda
  2. PATCH { description: null }
    - expect: HTTP 200 e descrição nula
  3. PATCH {}
    - expect: HTTP 200 sem alterações

#### 1.3. nickname-minusculo

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com nickname 'MeuCanal'
    - expect: HTTP 200 e nickname gravado como 'meucanal'

#### 1.4. nickname-em-uso

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com nickname de outro canal
    - expect: HTTP 409 com errorCode 'NICKNAME_ALREADY_TAKEN'
  2. PATCH com o nickname atual do próprio canal
    - expect: HTTP 200

#### 1.5. nickname-antigo-liberado

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH troca o nickname e outro usuário assume o antigo
    - expect: o segundo PATCH retorna HTTP 200

#### 1.6. validacao

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH com nickname de 2 caracteres, com '-' ou espaço, name vazio ou de 51 caracteres, description de 1001 caracteres e propriedade desconhecida ('user_id')
    - expect: cada caso retorna HTTP 400 com errorCode 'VALIDATION_ERROR'

#### 1.7. sem-token-e-sem-canal

**Covers AC:** #7
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PATCH sem token
    - expect: HTTP 401
  2. PATCH por usuário sem canal
    - expect: HTTP 404 com errorCode 'CHANNEL_NOT_FOUND'

