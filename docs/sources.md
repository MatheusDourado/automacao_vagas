# Fontes de vagas ativas

Fontes iniciais (RFC CA-10). Configuração em `config/sources.json`; smoke ao vivo com `node scripts/smoke_sources.ts` (via `scripts/task_runner.py`). O smoke não persiste dados e não roda em CI; informa por fonte `no_facts` (itens aceitos sem nenhum fato) e falha se houver rejeições ou itens sem fatos. Nos agregadores só-remotos (himalayas, remoteok, workingnomads) `workMode` é sempre preenchido, então `no_facts` não detecta campo renomeado; nesses, conferir data e local na saída. Argumentos limitam os conectores (`node scripts/smoke_sources.ts himalayas remoteok`); nome desconhecido falha.

## Execução única

`node scripts/run_once.ts [--db <caminho>] [--preferences <caminho>]` (via `scripts/task_runner.py`, fontes com pausa de 1 s) busca as fontes habilitadas (ver abaixo), persiste e aplica os filtros em SQLite (padrão `.local/careerops.sqlite`, ignorado pelo Git; preferências em `profile/preferences.json`). Somente GETs públicos e banco local; sem e-mail/Telegram. Imprime uma tabela de contagens por fonte e totais (nunca preferências); uma fonte com erro não interrompe as demais e o código de saída é 1. Rodar de novo não duplica vagas (contadas em `duplicates`). Lógica em `packages/ingest/src/run.ts`.

## Somente empresas brasileiras (MVP)

Cada fonte de `config/sources.json` tem `companyCountry` (ISO 3166-1 alfa-2 da sede da empresa, ou `mixed` para agregadores globais) e `enabled`. `config/discovery.json` (`{ "onlyBrazil": true }`) faz o ciclo (`ingestAll`, usado por run_once/pipeline) rodar só fontes `enabled` com `companyCountry` `BR` (`selectSources` em `packages/ingest`). Multinacionais e agregadores globais ficam `enabled: false` e voltam com `onlyBrazil: false` + `enabled: true`. ProgramaThor e os boards do GitHub são `BR` (quadros brasileiros em português). Gupy (`portal.api.gupy.io`) não foi adicionada: os endpoints de vagas testados em 03/12/2026 devolveram 404, sem API pública utilizável. Decisão em [ADR 0007](adr/0007-fontes-brasileiras.md). Termos de serviço das fontes novas (Inter, Wildlife Studios, RD Station, Neon) NÃO foram revisados, como as demais; só os endpoints públicos foram sondados.

## Método e termos

- Método: somente APIs públicas de job board, sem autenticação, sem login e sem scraping de páginas.
- Greenhouse: `GET boards-api.greenhouse.io/v1/boards/{token}/jobs`. A documentação exige autenticação apenas no envio de candidaturas; menciona possível limitação de taxa sem valores.
- Lever: `GET api.lever.co/v0/postings/{empresa}?mode=json`. Documentação sem chave para GET; sem limite declarado para leitura.
- Ashby: `GET api.ashbyhq.com/posting-api/job-board/{board}`. Documentação exige apenas o nome da página de vagas; não declara chave nem limites.
- Himalayas: `GET himalayas.app/jobs/api?limit=20[&cursor=...]`, paginação por cursor (`nextCursor`), no máximo 3 páginas (60 vagas) por execução; máximo documentado de 20 por requisição; sem chave (a chave grátis só eleva limites; sem chave o limite público é compartilhado). Termos da API (himalayas.app/terms, seção API, lidos em 03/12/2026): uso pessoal e comercial permitido; todo Apply deve usar o `applicationLink` fornecido (por isso `job.url` é ele); identificar o Himalayas como fonte com link visível; exibir só em sites/apps próprios, sem repassar a terceiros (agregadores, Google Jobs, LinkedIn); fazer cache, respeitar limites e remover vagas expiradas. Ferramenta pessoal privada: não republica; qualquer futura saída pública (e-mail/Telegram incluídos nos links) deve manter o link da vaga no Himalayas. Salário só com `salaryPeriod` annual/monthly (hourly/weekly sem fato); nível só quando há um único valor mapeável (Mid-level = pleno, Senior = senior); restrições de região vão para `location`, vazio = sem restrição declarada. robots.txt não bloqueia a API.
- Remote OK: `GET remoteok.com/api` (um JSON; o 1º elemento é o aviso legal e é ignorado). Termos no aviso: linkar de volta (com follow) para a URL no Remote OK e citar o Remote OK como fonte, senão suspendem o acesso; não usar a logo sem permissão. `job.url` é a URL original do Remote OK e o nome da fonte aparece em toda saída. Ferramenta pessoal, sem republicação. `salary_min/max` não declaram período (ex.: 960-1200 ao lado de 100000-125000), então o salário não vira fato. Tags entram na descrição ("Tags: ...") para a inferência de stack. robots.txt permite (`search=yes, ai-train=no, use=reference`): sem treino de modelos com esse conteúdo.
- Working Nomads: `GET www.workingnomads.com/api/exposed_jobs/` (JSON único, todas as categorias; os filtros decidem). Sem termos ou robots restritivos encontrados (`/terms` retornou 404; robots sem Disallow); sem limite declarado. Sem id próprio: `externalId` é a URL `/job/go/<id>/`. Categoria e tags entram na descrição.
- Agregadores (himalayas, remoteok, workingnomads): board único `all`; empresa vem de cada item; todas as vagas são remotas (`workMode` remote) e a restrição de região vai para `location`, nunca elimina no conector. User-Agent `careerops-bot (+https://github.com/MatheusDourado/automacao_vagas)` em todas as requisições.
- ProgramaThor (agregador): `GET programathor.com.br/jobs.rss` (board `jobs`, único permitido). Feed RSS 2.0 público, uma requisição por execução, sem autenticação; robots.txt (03/12/2026) não bloqueia o caminho. O feed não informa empresa, local nem modalidade em campos estruturados: empresa = fallback `ProgramaThor`, título sem o prefixo "Vaga:" e sem as hashtags finais (que divergem do título e não são usadas), senioridade e modalidade por `inferFacts`, `postedAt` = `pubDate` de cada item (a data do canal é antiga). `externalId` = link sem `utm_*`. Termos de uso do site NÃO revisados.
- We Work Remotely (agregador): `GET weworkremotely.com/categories/{board}.rss`; boards permitidos: `remote-full-stack-programming-jobs`, `remote-back-end-programming-jobs`, `remote-front-end-programming-jobs`. RSS 2.0 público, uma requisição por board e execução (o feed full-stack tem ~3 MB); robots.txt (03/12/2026) não bloqueia `/categories/`. Título "Empresa: Cargo" separado no primeiro ": "; `workMode` = remote (quadro só de vagas remotas); `<region>` vai para `location`. A categoria full-stack mistura vagas que não são de programação (ex.: analista de negócio, professor); o conector não filtra por cargo, então só os filtros e a pontuação posteriores as removem. O conector não elimina por região: itens "USA Only", "Canada Only", "Asia Only" etc. passam pelos filtros atuais (o usuário aceita remoto de qualquer lugar). Um futuro filtro de restrição geográfica pode usar `location` para isso. Termos de uso do site NÃO revisados.
- Parser RSS compartilhado em `packages/discovery/src/rss.ts` (sem dependência): CDATA, entidades e itens múltiplos; tag repetida mantém a primeira. Os feeds são enviados com `accept: application/rss+xml, application/xml` e User-Agent `careerops-bot`.
- Verificado em 03/12/2026: somente a documentação técnica pública das três APIs (autenticação e limites). Os Termos de Serviço de Greenhouse, Lever e Ashby e os termos de cada site de carreiras das empresas NÃO foram revisados; fazê-lo é pendência antes de uso contínuo. A documentação não declara termos específicos de uso para leitura; as chamadas são espaçadas (1 s) e com timeout. Reverificar se um provedor mudar a documentação.
- GitHub Issues (`github-issues`): `GET api.github.com/repos/{dono}/{repo}/issues?state=open&per_page=100` (no máximo 2 páginas por execução), para boards da comunidade que publicam vagas como issues. Sem autenticação, o limite anônimo da REST API é de 60 requisições por hora por IP (3 boards x 1 página = 3 por execução); estourar o limite devolve HTTP 403/429 e a fonte é reportada como erro sem derrubar as demais. User-Agent `careerops-bot (+https://github.com/MatheusDourado/automacao_vagas)`. O `board` é `dono/repo` validado por regex (`^[\w.-]+/[\w.-]+$`).
- Portais BR sem API oficial (`gupy`, `coodesh`, `trampos`), adicionados em 03/12/2026. Endpoints PÚBLICOS E NÃO DOCUMENTADOS (páginas e API interna dos próprios sites): podem mudar sem aviso; quando o formato muda o conector lança erro claro e a fonte é contada em `errors`, sem derrubar o ciclo. User-Agent `careerops-personal/0.1`, 1 s entre requisições, sem autenticação. Termos de uso e robots.txt dos três sites NÃO revisados.
  - Gupy: `GET portal.gupy.io/job-search/term={termo}` (board = termo de busca, uma fonte por termo). Lê o JSON de `<script id="__NEXT_DATA__">` em `props.pageProps.initialJobList` (`data[]` + `pagination {total, limit, offset}`). A paginação NÃO funciona: `offset` (query ou path) e `limit` são ignorados pelo servidor, que sempre devolve a 1ª página (12 vagas); por isso uma requisição por termo. `externalId`=`id`, `company`=`careerPageName` (às vezes um slogan ou "EMPRESA CONFIDENCIAL"), `workMode` de `workplaceType`, local = cidade, UF, `postedAt`=`publishedDate`.
  - Coodesh: `GET coodesh.com/sitemaps/jobs.xml` e depois cada página de vaga (JSON-LD `JobPosting`, direto ou em `@graph`). Só URLs `/jobs/` (sem `/en/`, `/es/`) com `lastmod` nos últimos 30 dias, mais recentes primeiro, no máximo 40 páginas por execução; vagas com `validThrough` vencido são descartadas. A camada de ingest não informa ids já conhecidos, então vagas vistas são rebuscadas (dedupe no banco); `knownIds` fica como evolução. `jobLocationType=TELECOMMUTE` vira `remote`. Muitas vagas são de multinacionais (ex.: Google) com a empresa registrada como BR na config; os filtros decidem.
  - Trampos: `GET trampos.co/api/v2/opportunities?page=N` (até 15 páginas, 12 por página) e detalhe `/api/v2/opportunities/{id}` só das vagas de tecnologia (categoria `ti` ou título com desenvolvedor/programador/engenheiro de software/front/back/full stack/mobile/devops/QA/dados). `url` = `trampos.co/oportunidades/{id}`; `home_office`/`hybrid` viram modalidade e `regime` CLT/PJ vira contrato. O site é majoritariamente de marketing/design: poucas vagas tech por execução.
- Verificado em 03/12/2026: somente a documentação técnica pública das APIs de Greenhouse, Lever e Ashby (autenticação e limites) e da REST do GitHub (acesso sem autenticação a repositórios públicos, limite anônimo, exigência de User-Agent). Os Termos de Serviço de Greenhouse, Lever, Ashby e GitHub e os termos de cada site de carreiras das empresas NÃO foram revisados; fazê-lo é pendência antes de uso contínuo. A documentação não declara termos específicos de uso para leitura; as chamadas são espaçadas (1 s) e com timeout. Reverificar se um provedor mudar a documentação.
- Contagem de vagas é do smoke de 03/12/2026 (todas aceitas, 0 rejeitadas, 0 sem fatos); varia no tempo e não indica vagas remotas no Brasil, que dependem dos filtros.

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
| Himalayas | himalayas | all | 60 (3 páginas) | 2026-12-03 |
| Remote OK | remoteok | all | 100 | 2026-12-03 |
| Working Nomads | workingnomads | all | 39 | 2026-12-03 |
| ProgramaThor | programathor | jobs | 41 | 2026-12-03 |
| We Work Remotely (full-stack) | weworkremotely | remote-full-stack-programming-jobs | 347 | 2026-12-03 |
| We Work Remotely (back-end) | weworkremotely | remote-back-end-programming-jobs | 33 | 2026-12-03 |
| We Work Remotely (front-end) | weworkremotely | remote-front-end-programming-jobs | 47 | 2026-12-03 |
| Inter | greenhouse | inter | 89 | 2026-12-03 |
| Wildlife Studios | greenhouse | wildlifestudios | 13 | 2026-12-03 |
| RD Station | greenhouse | rdstation | 1 | 2026-12-03 |
| Neon | lever | neon | 8 | 2026-12-03 |
| frontendbr/vagas | github-issues | frontendbr/vagas | 8 | 2026-12-03 |
| backend-br/vagas | github-issues | backend-br/vagas | 30 | 2026-12-03 |
| react-brasil/vagas | github-issues | react-brasil/vagas | 7 | 2026-12-03 |
| Gupy (6 termos) | gupy | desenvolvedor full stack, react native, desenvolvedor react, desenvolvedor node, desenvolvedor mobile, typescript | 3 a 12 por termo (só 1ª página) | 2026-12-03 |
| Coodesh | coodesh | all | 16 | 2026-12-03 |
| Trampos | trampos | all | 6 | 2026-12-03 |

## GitHub Issues: mapeamento

Boards (smoke de 03/12/2026, todos com issues abertas e criadas em 2026): `frontendbr/vagas` (8), `backend-br/vagas` (30), `react-brasil/vagas` (7); 0 rejeitadas, 0 sem fatos. Pull requests, issues com label `Avisos` e issues de regras com título `[PT-BR]`/`[EN-US]` são ignoradas.

| Campo | Origem |
|---|---|
| `externalId` e `url` | `html_url` (único entre boards; o número da issue repete entre repositórios) |
| `title` | `title` |
| `description` | `body` (markdown); se vazio, o título |
| `postedAt` | `created_at` |
| `company` | título terminando em `na Empresa` ou `@ Empresa` (o ÚLTIMO `na`/`@` do título; até 4 palavras, iniciando em maiúscula e sem começar por Área/Time/Equipe/Empresa/Vaga/Projeto/Plataforma/Squad); senão `company` da fonte; senão o board. Padrões como `- Empresa` são ambíguos e não são lidos |
| `location` | primeira tag `[...]` do título, se não for modalidade nem lista (`A ou B`) |
| `workMode` | labels `Remoto` = remote, `Híbrido` = hybrid, `Presencial` = onsite |
| `seniority` | labels `Pleno` = pleno, `Sênior`/`Senior` = senior, `Júnior` e `Estágio` = junior; `Especialista` é ignorado. `junior` não está em `acceptedSeniorities`, então elimina; a inferência por título (`heuristics.ts`) segue sem produzir junior |
| `contractType` | labels `CLT` = clt, `PJ` = pj |

Regra de labels: sem nenhum label do campo, `inferFacts` pode preencher (workMode e seniority); com labels em conflito (Pleno+Sênior, Remoto+Híbrido, CLT+PJ, Júnior+Pleno) o fato fica sem valor e NÃO é inferido do título.

Labels são normalizados (sem emoji, acento ou caixa), por isso `👴 Senior` e `🏢 Remoto` do react-brasil equivalem a `Sênior` e `Remoto`.

## Evals e recaptura

`pnpm evals` roda os conectores e filtros offline sobre `evals/fixtures/` (vagas reais capturadas uma vez em 03/12/2026; só campos lidos pelos conectores, e-mails removidos) e compara com `evals/cases.json`. Ver [runbook de entrega](runbooks/delivery.md#suítes-de-promoção). Para listar candidatas: `node evals/capture.ts` (rede, não roda em CI); para congelar novas: `node evals/capture.ts greenhouse/<board>/<id> lever/<empresa>/<id> ashby/<board>/<id>` e então rotular o caso em `cases.json` lendo o texto da vaga. Antes do commit, revisar manualmente cada fixture novo em busca de dados pessoais (nomes de recrutadores, e-mails, telefones, links pessoais); o scrub de `capture.ts` cobre e-mails e telefones por padrão, não substitui a revisão. Fixtures existentes são congelados: não recapturar para "consertar" um resultado.
