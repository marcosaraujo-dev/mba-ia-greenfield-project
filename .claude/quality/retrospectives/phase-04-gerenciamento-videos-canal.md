# Retrospectiva — phase-04-gerenciamento-videos-canal

Fontes: `docs/phases/phase-04-gerenciamento-videos-canal/phase-04-gerenciamento-videos-canal.md` (plano, equivalente ao `tasks.md`) e `progress.md`. Não há histórico git da fase (nada commitado), então o "plano original" é o plano atual: o arquivo não mostra SIs adicionados nem removidos.

## Planejado vs Executado
- SIs planejados: 15 (SI-04.1 a SI-04.15)
- SIs executados: 15 (15/15 completed)
- Scope creep em SIs: 0% [OK]
- Desvios de escopo dentro de SIs (4): ver abaixo

## Desvios registrados
1. SI-04.1: `tsconfig.json` ganhou `"multer"` em `types` (o plano só citava `@types/multer`).
2. SI-04.4: `Category` entrou em `ALL_ENTITIES` de 13 specs existentes e no `forFeature` do `WorkerModule` (a relação `Video.category` exige o metadata).
3. SI-04.9: `FileTypeValidator` do Nest foi trocado por `ThumbnailFileValidator` + `detectImageType` (magic number), porque `file-type` é ESM e quebra sob Jest (CJS). O desvio foi registrado depois em `progress.md`, no plano, em `library-refs.md`, no `context.md` e na revisão do TD-03.
4. Fora de SI: `MODULE_BOOT_TIMEOUT_MS` em `auth.service.integration-spec.ts` (boot > 5 s) e reformatação acidental de `confirmation.hbs`, `password-reset.hbs` e `jest-e2e.json`.

## Critérios de Aceite
- Originais: critérios do plano por SI + Definition of Done
- Alterados durante a execução: 1 (SI-04.9, validação de tipo de imagem)

## Precisão de Planejamento: 14/15 = 93%
SIs concluídos como planejados, exceto SI-04.9.

## Resultado final
Unit 200, integração 164 (20 suítes), e2e 156 (22 suítes); `tsc --noEmit` 0; `npm run lint` 0. Rodados em camadas separadas, `--runInBand` onde indicado.

## Achados do /code-review (confirmados e corrigidos)
- `page` sem teto: `?page=1e20` gerava `OFFSET` fora do bigint e 500 em rota pública. Agora `@Max(MAX_PAGE)` e 400.
- `abortUpload` deixava órfã a thumbnail customizada no storage.
- `replaceThumbnail`: falha ao apagar a thumbnail antiga virava 500 depois do save. Agora é best-effort.
- Descrição Swagger de `GET /channels/:nickname` omitia `createdAt`/`updatedAt`.

## Lições Aprendidas
- Rota pública com paginação precisa de teto em `page`, não só em `pageSize`; teste de validação deve incluir notação científica.
- Operação que grava no storage e no banco deve tratar a limpeza do objeto antigo como best-effort e limpar objetos em todo caminho que apaga a linha.
- Quando uma decisão do plano é substituída durante a implementação (SI-04.9), atualizar também `library-refs.md` e o plano, não só `progress.md`.
- Rodar `prettier` por arquivo/IDE reformata arquivos fora do escopo (`.hbs`, JSON); conferir `git diff --stat` antes de fechar a fase.
- Especificar no plano, desde o início, que entidades novas com relação exigem atualizar todas as listas `ALL_ENTITIES` (custou 13 specs no SI-04.4).

## Pendências para o usuário
- Reverter os `.hbs` e `jest-e2e.json` (ruído cosmético; `.hbs` perdeu `<!DOCTYPE html>`).
- (Feito) `library-refs.md`, o plano e o `context.md` já refletem o desvio do SI-04.9.
- Container `worker` está `Exited (1)` desde 17/12 (SIGTERM, não falha de código); subir com `docker compose up -d worker`.
