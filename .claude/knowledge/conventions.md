# Convenções — StreamTube

### CONV-001 — Decisão que muda na implementação atualiza todos os artefatos
- Quando uma decisão do plano é substituída durante a implementação (ex.: SI-04.9, `FileTypeValidator` → `ThumbnailFileValidator`), atualizar no mesmo momento `progress.md`, o plano, `library-refs.md` e a revisão do TD em `docs/decisions/`, não só `progress.md`.
- Origem: Fase 04 (retrospectiva) — 2026-12-22

### CONV-002 — Conferir o diff real antes de fechar a fase
- Antes de declarar a fase concluída, rodar `git diff --ignore-cr-at-eol --stat` (core.autocrlf=true gera ruído de CRLF) e confirmar que só há mudanças da fase; formatação alheia (ex.: prettier em `.hbs`, `jest-e2e.json`) é revertida ou separada.
- Origem: Fase 04 (retrospectiva) — 2026-12-22
