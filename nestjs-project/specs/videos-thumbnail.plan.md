---
subproject: backend
runner: jest+supertest
scope: phase-04-gerenciamento-videos-canal
si: SI-04.9
target_file: nestjs-project/test/videos-thumbnail.e2e-spec.ts
---

# PUT /videos/:publicId/thumbnail Test Plan

## Application Overview

Troca da thumbnail por multipart validada por magic number e limite de 2 MiB.

## Test Scenarios

### 1. PUT /videos/:publicId/thumbnail

**Setup:** truncate das tabelas (`cleanAllTables`) em `beforeEach` e categorias de teste inseridas; `createE2eApp` com `AppModule`, `ValidationPipe` e filtros globais de `main.ts`; usuário com canal autenticado via `registerConfirmAndLogin`; vídeos criados com `seedVideo`; MinIO e Redis dos serviços Compose.

#### 1.1. png-valido

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PUT multipart com campo 'file' PNG real de menos de 2 MiB pelo dono
    - expect: HTTP 200; thumbnail.url aponta para videos/{id}/thumbnail-custom.png e o objeto existe no MinIO

#### 1.2. thumbnail-gerada-preservada

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PUT com PNG válido em vídeo que já tem thumbnail_key do worker
    - expect: thumbnail_key permanece no banco e o objeto gerado permanece no storage

#### 1.3. troca-de-extensao

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PUT com PNG e depois PUT com JPEG
    - expect: custom_thumbnail_key passa para thumbnail-custom.jpg e o objeto .png deixa de existir

#### 1.4. conteudo-invalido

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PUT com arquivo de texto nomeado foto.png
    - expect: HTTP 422 e nenhum objeto gravado

#### 1.5. tamanho-e-ausencia

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PUT com arquivo de 2 MiB + 1 byte
    - expect: HTTP 413
  2. PUT sem a parte 'file'
    - expect: HTTP 422

#### 1.6. nao-dono-e-sem-token

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T19:37:37Z

**Steps:**
  1. PUT com token de outro usuário e com publicId inexistente
    - expect: HTTP 404 com errorCode 'VIDEO_NOT_FOUND'
  2. PUT sem token
    - expect: HTTP 401

