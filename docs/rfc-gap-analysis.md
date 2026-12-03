# Análise de lacunas — RFC-001 v2 × código

Data: 03/12/2026. Base: `origin/dev` `ddd76ae`, auditada no Mac mini M4. Leitura de código e testes; a execução de `pnpm verify` (212 testes) e `pnpm evals` no Mac está registrada no [relatório de bootstrap](bootstrap-report.md). Status: PASS, PARTIAL, MISSING, DIVERGENT.

| Requisito | Status | Evidência | Próximo passo |
|---|---|---|---|
| Monorepo TS/pnpm | PARTIAL | `pnpm-workspace.yaml`; 6 de 11 pacotes do RFC (contracts, db, discovery, ingest, profile, scoring) | Criar pacotes conforme cada módulo |
| Contratos Zod | PARTIAL | `packages/contracts/src/job.ts`, `evidence.ts`, `application.ts` | Schemas de saída LLM (JobExtraction, FitAssessment, TailoredCv, EmailDraft, ReplyClass) |
| Descoberta/normalização | PARTIAL | 8 conectores em `packages/discovery/src/index.ts`; 29 fontes em `config/sources.json` | Alertas por e-mail; integrar `feat/source-github-issues` |
| SQLite/migrações/WAL | PASS | `packages/db/src/database.ts:16`; `migrations/0001`, `0002`; `database.test.ts` | Tabelas sources, artifacts, approvals, actions, heartbeats |
| Perfil mestre com Evidence IDs | MISSING | `packages/profile` só carrega preferências | Schema e loader de `master_profile` |
| Rubrica 40/20/15/10/10/5, corte 0,75 | MISSING | `packages/scoring/src/index.ts` exporta apenas filtros | Implementar `assess_fit` |
| Filtros eliminatórios antes do LLM | PASS | `packages/scoring/src/filters.ts`; `filters.test.ts`; 40 casos em `evals` | — |
| Deduplicação (chave + similaridade) | DIVERGENT | só `(source_id, external_id)` em `packages/db/src/schema.ts:16` | `dedupe_key` entre plataformas + similaridade |
| Fila durável/lease/retry | PARTIAL | `packages/db/src/tasks.ts` (enqueue, claimTask) | complete/fail/backoff; ampliar tipos |
| Máquina de estados | PARTIAL | `packages/db/src/transitions.ts:60` cobre discovered/scored | Fechar transições por módulo |
| CV ATS/Typst | MISSING | — | Entrega 2 |
| Writer/e-mail ≤150 palavras | MISSING | — | Entrega 2 |
| Bot Telegram (allowlist, HMAC, 72 h) | MISSING | — | Entrega 3 |
| Outbox/executor, `ORCA_DRY_RUN` | MISSING | — | Entrega 4 |
| Tracker Gmail | MISSING | — | Pós-marco |
| Dashboard Next.js | MISSING | — | Entrega 5 |
| launchd, agendador, heartbeat | MISSING | `scripts/run_once.ts` é execução manual | Após aplicação validada no Mac |
| Fixtures de injeção (CA-09) | MISSING | — | Junto do primeiro uso de LLM |
| Camada LLM (`packages/llm`, prompts) | MISSING | nenhuma chamada LLM no código | Antes de scoring semântico |

## Critérios de aceite

Nenhum CA-01..CA-10 possui teste de aceite (`docs/acceptance/offline-foundation.md`). Blocos parciais: retomada por lease (CA-08), dedupe de tarefas (CA-07), `termsCheckedAt` validado por fonte (CA-10, embora `docs/sources.md` diga que os termos não foram revisados).

## Divergências já registradas

Node 24.18+ em vez de 22 (ADR 0001); preferências em JSON privado em vez de `config/profile.yaml`; fontes em `config/sources.json` em vez de `companies.yaml`; pacote `ingest` fora do RFC; ADRs 0001–0004 de 0001–0010 previstos. Ajustes abertos estão em [arquitetura](architecture.md).

## Branch não integrada

`origin/feat/source-github-issues` (2 commits, sem PR): conector GitHub Issues e `seniority: "junior"` no contrato compartilhado. Fonte fora dos tiers do RFC e termos não revisados; requer decisão antes do merge.

## Ordem proposta para o marco

1. Perfil mestre com Evidence IDs.
2. Rubrica de score explicável (determinística primeiro; LLM só onde necessário).
3. Deduplicação entre plataformas.
4. Camada LLM com schemas Zod e fixtures de injeção.
5. CV/e-mail, Telegram, executor dry-run, dashboard — nessa ordem.
