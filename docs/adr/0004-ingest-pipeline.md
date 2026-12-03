# ADR 0004 — pipeline de ingestão offline

Data: 03/12/2026. Status: adotado. Fonte: RFC-001 v2 (fluxo 3.1: persistir vagas descobertas e aplicar filtros sem LLM).

## Decisão

`packages/ingest` expõe `ingest(db, items, preferences, now)`. Sem rede, agendador ou CLI. Cada item `{ job, facts }` (mesmo formato emitido por discovery, sem importá-lo) é tratado assim:

1. Valida com `rawJobSchema` e `jobFactsSchema`; inválido é contado em `invalid` e nada é gravado.
2. Se (`sourceId`, `externalId`) já existe, conta `duplicates` e não altera nada (idempotente).
3. Senão `createApplication` grava vaga (com `facts`), candidatura `discovered` e evento em uma transação por item.
4. `evaluateFilters`: reprovada vira `filtered_out` via `transition` (ator `filters`) com as razões só no resultado, sem colunas novas; aprovada fica `discovered`; `invalid` fica `discovered` com os problemas no resultado e nunca vai para `filtered_out`.

Retorno: `{ inserted, duplicates, invalid, filteredOut, kept, details }`. `kept` inclui as vagas aprovadas e as não avaliáveis (`kept_unevaluated`). Timestamps vêm do `now` injetado.

## Consequências

- Migração `0002_job_facts` adiciona `jobs.facts` (JSON, nulável); `createApplication` aceita `facts` opcional.
- A gravação da vaga e a transição para `filtered_out` são transações separadas: uma queda entre elas deixa a vaga em `discovered` e a reingestão a trata como duplicada. Para fechar essa janela, uma duplicata cuja candidatura ainda está em `discovered` é reavaliada com os `jobs.facts` gravados e movida para `filtered_out` se reprovar (contada em `duplicates` e `filteredOut`); se passar, nada é escrito.
- Uso single-writer: violação de unicidade no insert (escrita concorrente) é tratada como duplicata.
- Erro inesperado de banco propaga; itens anteriores permanecem gravados e o item com falha não deixa linhas parciais.
