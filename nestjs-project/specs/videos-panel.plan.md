---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.11
target_file: nestjs-project/test/videos-panel.e2e-spec.ts
---

# GET /videos Test Plan

## Application Overview

Painel paginado dos vídeos do próprio canal em qualquer status.

## Test Scenarios

### 1. GET /videos

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. padroes

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /videos sem parâmetros
    - expect: HTTP 200 com { items, total, page: 1, pageSize: 20 } ordenado por created_at decrescente

#### 1.2. filtro-ordenacao-paginacao

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /videos?status=published&pageSize=5&sortBy=published_at&order=asc
    - expect: filtro, tamanho de página e ordenação conforme pedido; total conta só os publicados

#### 1.3. parametros-invalidos

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /videos com pageSize=51, page=0, status=ready e sortBy=title
    - expect: cada caso retorna HTTP 400 com errorCode 'VALIDATION_ERROR'

#### 1.4. campos-do-item

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /videos com vídeos em todos os status
    - expect: cada item tem publicId, title, status (rótulo), visibility, thumbnail, viewCount, likeCount, commentCount, publishedAt e createdAt

#### 1.5. isolamento-e-sem-token

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /videos com vídeos de dois usuários
    - expect: cada usuário vê só os próprios
  2. GET /videos sem token
    - expect: HTTP 401

#### 1.6. detalhe-nao-capturado

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. GET /videos/:publicId do dono
    - expect: HTTP 200 com o VideoDetail, não a listagem

