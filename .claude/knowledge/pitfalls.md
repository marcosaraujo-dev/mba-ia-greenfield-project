# Pitfalls — StreamTube

> Erros a não repetir. Formato: ver `~/.claude/knowledge/pitfalls.md`. Consultar antes de implementar na área.

### PIT-001 — `page` sem teto nas rotas públicas paginadas
- **Área**: nestjs-project / paginação / rotas públicas
- **Sintoma**: `?page=1e21` (notação científica) ou valores enormes geram `OFFSET` fora do intervalo e erro/lentidão no banco
- **Causa-raiz**: só `pageSize` tinha teto (`MAX_PAGE_SIZE`); `page` aceitava qualquer inteiro/float exponencial
- **Jeito certo**: limitar `page` (`@Max`) no DTO de paginação e cobrir nos testes valores grandes e notação científica
- **Gatilho de detecção**: nova rota paginada, sobretudo pública/anônima
- **Origem**: Fase 04 (revisão) — 2026-12-22
- **Reincidências**: 0

### PIT-002 — Limpeza de storage esquecida ao apagar a linha
- **Área**: nestjs-project / videos / storage
- **Sintoma**: objetos órfãos no bucket depois de um caminho que remove/substitui o registro
- **Causa-raiz**: a limpeza foi implementada só no caminho principal
- **Jeito certo**: todo caminho que apaga a linha apaga também o objeto, best-effort (falha de storage é logada e não desfaz nem bloqueia a operação de banco)
- **Gatilho de detecção**: qualquer `delete`/`remove`/troca de `*_key` em service de vídeo
- **Origem**: Fase 04 (retrospectiva) — 2026-12-22
- **Reincidências**: 0
