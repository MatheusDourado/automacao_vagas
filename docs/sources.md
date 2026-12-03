# Fontes de vagas ativas

Fontes iniciais (RFC CA-10). Configuração em `config/sources.json`; smoke ao vivo com `node scripts/smoke_sources.ts` (via `scripts/task_runner.py`). O smoke não persiste dados e não roda em CI; informa por fonte `no_facts` (itens aceitos sem nenhum fato) e falha se houver rejeições ou itens sem fatos.

## Execução única

`node scripts/run_once.ts [--db <caminho>] [--preferences <caminho>]` (via `scripts/task_runner.py`, 22 fontes com pausa de 1 s) busca todas as fontes, persiste e aplica os filtros em SQLite (padrão `.local/careerops.sqlite`, ignorado pelo Git; preferências em `profile/preferences.json`). Somente GETs públicos e banco local; sem e-mail/Telegram. Imprime uma tabela de contagens por fonte e totais (nunca preferências); uma fonte com erro não interrompe as demais e o código de saída é 1. Rodar de novo não duplica vagas (contadas em `duplicates`). Lógica em `packages/ingest/src/run.ts`.

## Método e termos

- Método: somente APIs públicas de job board, sem autenticação, sem login e sem scraping de páginas.
- Greenhouse: `GET boards-api.greenhouse.io/v1/boards/{token}/jobs`. A documentação exige autenticação apenas no envio de candidaturas; menciona possível limitação de taxa sem valores.
- Lever: `GET api.lever.co/v0/postings/{empresa}?mode=json`. Documentação sem chave para GET; sem limite declarado para leitura.
- Ashby: `GET api.ashbyhq.com/posting-api/job-board/{board}`. Documentação exige apenas o nome da página de vagas; não declara chave nem limites.
- Verificado em 03/12/2026: somente a documentação técnica pública das três APIs (autenticação e limites). Os Termos de Serviço de Greenhouse, Lever e Ashby e os termos de cada site de carreiras das empresas NÃO foram revisados; fazê-lo é pendência antes de uso contínuo. A documentação não declara termos específicos de uso para leitura; as chamadas são espaçadas (1 s) e com timeout. Reverificar se um provedor mudar a documentação.
- Contagem de vagas é do smoke de 03/12/2026 (todas aceitas, 0 rejeitadas); varia no tempo e não indica vagas remotas no Brasil, que dependem dos filtros.

## Fontes

A data por empresa é a da leitura da documentação do provedor (campo `termsCheckedAt`), não de revisão de termos de serviço.

| Empresa | Conector | Board | Vagas (smoke) | Docs da API verificados |
|---|---|---|---|---|
| QuintoAndar | greenhouse | quintoandar | 94 | 2026-12-03 |
| VTEX | greenhouse | vtex | 28 | 2026-12-03 |
| EBANX | greenhouse | ebanx | 41 | 2026-12-03 |
| Stone | greenhouse | stone | 159 | 2026-12-03 |
| C6 Bank | greenhouse | c6bank | 167 | 2026-12-03 |
| Wellhub (Gympass) | greenhouse | gympass | 77 | 2026-12-03 |
| Clara | greenhouse | clara | 132 | 2026-12-03 |
| Wizeline | greenhouse | wizeline | 29 | 2026-12-03 |
| GitLab | greenhouse | gitlab | 237 | 2026-12-03 |
| Grafana Labs | greenhouse | grafanalabs | 148 | 2026-12-03 |
| Tailscale | greenhouse | tailscale | 84 | 2026-12-03 |
| Elastic | greenhouse | elastic | 364 | 2026-12-03 |
| Toptal | lever | toptal | 24 | 2026-12-03 |
| Kavak | lever | kavak | 4 | 2026-12-03 |
| Nubank | ashby | nubank | 103 | 2026-12-03 |
| Supabase | ashby | supabase | 83 | 2026-12-03 |
| PostHog | ashby | posthog | 9 | 2026-12-03 |
| Linear | ashby | linear | 31 | 2026-12-03 |
| Docker | ashby | docker | 43 | 2026-12-03 |
| Sentry | ashby | sentry | 39 | 2026-12-03 |
| Temporal | ashby | temporal | 96 | 2026-12-03 |
| Zapier | ashby | zapier | 8 | 2026-12-03 |

## Evals e recaptura

`pnpm evals` roda os conectores e filtros offline sobre `evals/fixtures/` (vagas reais capturadas uma vez em 03/12/2026; só campos lidos pelos conectores, e-mails removidos) e compara com `evals/cases.json`. Ver [runbook de entrega](runbooks/delivery.md#suítes-de-promoção). Para listar candidatas: `node evals/capture.ts` (rede, não roda em CI); para congelar novas: `node evals/capture.ts greenhouse/<board>/<id> lever/<empresa>/<id> ashby/<board>/<id>` e então rotular o caso em `cases.json` lendo o texto da vaga. Antes do commit, revisar manualmente cada fixture novo em busca de dados pessoais (nomes de recrutadores, e-mails, telefones, links pessoais); o scrub de `capture.ts` cobre e-mails e telefones por padrão, não substitui a revisão. Fixtures existentes são congelados: não recapturar para "consertar" um resultado.
