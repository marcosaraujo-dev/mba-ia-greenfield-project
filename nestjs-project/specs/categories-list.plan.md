---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.5
target_file: nestjs-project/test/categories-list.e2e-spec.ts
---

# GET /categories Test Plan

## Application Overview

Lista pública e somente leitura das categorias da plataforma.

## Test Scenarios

### 1. GET /categories

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. lista-ordenada

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /categories sem token com as categorias do seed
    - expect: HTTP 200; array de { id, slug, name } ordenado por name ascendente

#### 1.2. lista-vazia

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /categories com a tabela vazia
    - expect: HTTP 200 com []

#### 1.3. throttle-videos

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. 61 requisições a GET /categories em 60 s
    - expect: a 61ª retorna HTTP 429

#### 1.4. modulo-inicializa

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. Subir AppModule com CategoriesModule
    - expect: a aplicação inicializa sem erro de injeção de dependência

