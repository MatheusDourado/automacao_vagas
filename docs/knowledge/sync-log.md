# Auditoria KNOW-01

## source-rss-2026-12-03

- escopo: conectores `programathor` (jobs.rss) e `weworkremotely` (3 categorias RSS) com parser RSS 2.0 minimo compartilhado (sem dependencia) e helper `getText`; registrados em run_once, smoke, validateSources (via lista de fetchers) e config/sources.json; WWR grava `<region>` em location sem eliminar por regiao.
- delta: novos packages/discovery/src/{rss,programathor,weworkremotely}.ts, tests/rss.test.ts, tests/fixtures/{programathor,weworkremotely}.xml; alterados common.ts, index.ts, scripts/run_once.ts, scripts/smoke_sources.ts, config/sources.json, docs/sources.md, docs/knowledge/index.md, manifesto. Sem renomes ou deleções.
- gates (pós-revisão, rebase em dev): pnpm verify 211 testes, task 6462f57139bc4ddcb7c707d5c67a21de SUCCEEDED/0 (anterior 811bf6eb2ec44866adb02cf2d51e94ee falhou só por import duplicado do rebase); smoke ao vivo task 5d564f2a3f4545159189b2262d2ea5ff (`node scripts/smoke_sources.ts programathor weworkremotely`). Gates originais: pnpm verify 199 testes, task 0a860bb8dea14d65a95f12ab1161ce6e SUCCEEDED/0; install --frozen-lockfile 90cf836d6ab748888dec34decfd1e89b; smoke ao vivo (task 047226be4f284ae29073fdf9082f764f): programathor/jobs 41 aceitas/0 rejeitadas/0 sem fatos, wwr full-stack 347/0/0, back-end 33/0/0, front-end 47/0/0.
- revisão Opus REPROVADO: ReDoS em programathor, rss quadrático; corrigidos (corte linear por search, parser por indexOf; testes com 30 hashtags e item sem fechamento; nota sobre vagas não-programação do WWR full-stack). Rebase sobre dev com #21 (himalayas/remoteok/workingnomads), getText reutiliza USER_AGENT, smoke por argumento.
- re-revisão Opus: APROVADO; aplicados: tag filha sem fechamento encerra o item (fim da varredura quadrática), manifesto ressincronizado sobre a base rebaseada; verify 3ef89a4a15564bb485bfc568280da253 (212 testes); smoke fecb4d18c43a42569f337abcf6594595 (programathor 41, wwr 346/33/47, 0 erros).

## source-github-issues-2026-12-03

- escopo: conector `github-issues` (boards da comunidade que publicam vagas como issues: frontendbr/vagas, backend-br/vagas, react-brasil/vagas); modalidade, senioridade e contrato lidos de labels, local da tag inicial do título, empresa só de "na X"/"@ X"; board `dono/repo` aceito em validateSources só para esse conector; limite anônimo de 60 req/h documentado.
- delta: novos packages/discovery/src/github-issues.ts, tests/github-issues.test.ts, tests/fixtures/github-issues.json; alterados discovery index.ts, packages/ingest/src/run.ts, scripts/run_once.ts, scripts/smoke_sources.ts, config/sources.json, docs/sources.md, manifesto. Sem renomes ou deleções.
- gates (apos revisao e rebase sobre dev com #21): pnpm verify 204 testes, task 61bc42a1c4314fd791caa80f9a9dbf24 SUCCEEDED/0 (tentativas anteriores 1b186c60cfdc45878d16bc39e1bea75f erro de sintaxe no teste, 072a85d4858947a8bd48f983f66b97a2 e b46c664749704d07a88bdc73774a97cf falharam por tipo em filters.ts e teste de contrato com junior, corrigidos); pnpm evals PASS task 151939c8ffd84579bdc81bad1df05458; install 6a57752e71f14ea9bdebafeaa4b862f6; smoke ao vivo `smoke_sources.ts github-issues` task a7327c1ead4c4482b7eddd530dab2c73: frontendbr 8, backend-br 30, react-brasil 7, rejected=0, no_facts=0; unittest 4a8319c400e54bdab25cf1b12138519e (17 testes) OK.
- revisao Opus: APROVADO com riscos, aplicados: empresa = ULTIMO "na"/"@" (com guarda de primeira palavra Area/Time/Equipe etc. e ate 4 palavras); labels em conflito deixam o fato sem valor, sem inferFacts (so ausencia de label deixa inferir); labels Junior/Estagio mapeiam para novo valor `junior` em jobFactsSchema (filters elimina por seniority_not_accepted; acceptedSeniorities inalterado; heuristics.ts nao infere junior, fica para PR proprio com relabel de evals); ADR 0003 e sources.md atualizados. delta adicional: packages/contracts/src/job.ts, packages/scoring/src/filters.ts, testes de contrato e filtros, docs/adr/0003-scoring-filters.md.

## source-remote-json-2026-12-03

- escopo: conectores de agregadores 100% remotos com API JSON publica (himalayas, remoteok, workingnomads; board unico `all`); `getJson` passa a enviar User-Agent `careerops-bot (+https://github.com/MatheusDourado/automacao_vagas)` em todas as fontes; `assertAllBoard`; smoke aceita lista de conectores como argumentos. Himalayas pagina por cursor (max 3 paginas x 20); Remote OK ignora o aviso legal e mantem a URL original; salario so quando o periodo e explicito (Himalayas annual/monthly; Remote OK e Working Nomads sem fato).
- delta: novos packages/discovery/src/{himalayas,remoteok,workingnomads}.ts, tests/aggregators.test.ts, tests/fixtures/{himalayas,remoteok,workingnomads}.json (capturadas em 03/12/2026, descricoes truncadas, sem PII); alterados common.ts, index.ts, scripts/run_once.ts, scripts/smoke_sources.ts, config/sources.json, docs/sources.md, docs/knowledge/index.md, manifesto. Sem renomes ou deleções.
- local_sync: task e41731bf5ffc43c883e1118e59c35a8f SUCCEEDED/0; unittest 8ee6364fd5cb4b9996d102882e1c901b SUCCEEDED/0 (17 testes); recall contract OK.
- gates: pnpm verify 188 testes, task dc17ebc6984e4c83a432eba2681b8d60 SUCCEEDED/0 (1a tentativa 6c0e8433ad484b90ba495dd944568e2f falhou so por nome de empresa errado na asserção, corrigido); install --frozen-lockfile 96f2e6cda3ed48c09b6a21e0a990b694; smoke ao vivo dos 3 conectores, task 657af23ed19d4aa183bea03af3b0318b: himalayas fetched=60, remoteok 100, workingnomads 39, rejected=0, no_facts=0.
- revisão Opus: APROVADO com 2 riscos baixos, ambos aplicados (smoke falha com conector desconhecido; docs: no_facts não se aplica a agregadores só-remotos).

## ci-promotion-macos-gate-2026-12-03

- escopo: fecha brecha do gate de promoção apontada pela auditoria Fable da v0.1 (check `ci` do push em dev, com macOS pulado, satisfazia o PR dev→homol no mesmo SHA); macOS também roda `pnpm evals`; `/docs/*.pdf` ignorado (CV fora do repo público em qualquer clone).
- delta: .github/workflows/ci.yml, .gitignore, docs/runbooks/delivery.md, manifesto. Sem renomes ou deleções.

## run-once-2026-12-03

- escopo: orquestrador runOnce (packages/ingest/src/run.ts) e CLI scripts/run_once.ts (fontes -> ingest, SQLite local); validação de fontes movida do smoke para o pacote ingest; smoke reporta itens sem fatos; teste de profile garante que o valor numérico inválido não vaza.
- delta: novos packages/ingest/src/run.ts, packages/ingest/tests/run.test.ts, scripts/run_once.ts; alterados packages/ingest/src/index.ts, scripts/smoke_sources.ts, packages/profile/tests/profile.test.ts, docs/sources.md, manifesto. Sem renomes ou deleções.
- gates: pnpm verify 93 testes, task dd34196851954c3b8a90819313d12939 SUCCEEDED/0 (anterior f3f1148b57704a3bbedaeac07aa15984 falhou só por formatação Biome, corrigida); install --frozen-lockfile 63139f64550249b68acda3ba4e91d865.
- local_sync: task fc4310dfbd3c443a99fcdbf39a833902 SUCCEEDED/0; unittest 978fea16a80a446f84fc215e1a0e0184 SUCCEEDED/0 (17 testes). Recall contract OK.

- revisão Opus: APROVADO com 4 ajustes aplicados (export duplicado, fileURLToPath no teste, flag sem valor falha, teste de withoutFacts); verify 2fc2936da0ac41d5a1702a0e42f71ec2, 94 testes.
## salary-floors-2026-12-03

- escopo: piso salarial por contrato (PJ/CLT), modalidade e senioridade; presencial aceito só em onsiteLocations; contractType opcional em jobFactsSchema.
- delta: packages/contracts/src/job.ts, packages/scoring (src, tests), packages/profile/tests, packages/ingest/tests, config/preferences.example.json (sintético), docs/adr/0003-scoring-filters.md, docs/product.md; manifesto. Sem renomes ou deleções.
- gates: pnpm verify 102 testes PASS, task 928d5ea55be74ea998e0f442169f0b6e SUCCEEDED/0 (1ª tentativa b56ee9a21bb048ef80297ba905d8f41a falhou: teste de ingest usava presencial sem local, corrigido); python unittest OK; sync e recall OK.

- revisão Opus: REPROVADO (hashes sobre CRLF, razões 1,3 e cidade real no repo público, piso anual sem teste, migração não documentada); corrigido: arquivos em LF e hashes recalculados, exemplos 1,5/2 e "Cidade Presencial", teste de piso anual, nota de migração na ADR 0003. verify 52e8530a11c7429eaa2c052bbee424c6, 103 testes.

## evals-filters-2026-12-03

- escopo: suite `evals` real (triagem deterministica: conectores + filtros sobre 39 vagas publicas congeladas, rotulos manuais, preferencias sinteticas); job `evals` no ci.yml e no agregador `ci`; `evals: "ci"` em promotion-gates.json; docs. Rebase sobre dev com salary-floors e run-once: preferences.json no novo schema (pj, seniorMultiplier, cltDivisor, onsiteLocations); 2 casos relabelados so por mudanca de regra (sentry-7ed2b263, temporal-01e59346 ganham salary_below_floor), com note. Heuristicas deterministicas gerais em packages/discovery/src/heuristics.ts (seniority do titulo; workMode de local/titulo/descricao), usadas pelos 3 conectores so quando o campo estruturado nao existe.
- delta: novos evals/ (capture.ts, run.ts, cases.json, preferences.json, fixtures/*.json), packages/discovery/src/heuristics.ts e tests/heuristics.test.ts; alterados conectores greenhouse/lever/ashby, discovery.test.ts, ci.yml, promotion-gates.json, package.json, tsconfig.json, biome.json, delivery.md, sources.md, AGENTS.md (suite pending: hoje nenhuma), memory.json (resumo e hash de environment.contract; resumo reverificado verdadeiro), manifesto. Sem deletions.
- decisao do revisor (Opus), 03/12: "Senior Staff"/"Senior Principal" (palavras adjacentes) = um nivel staff; faixa de niveis ("Senior / Staff", " or ", " ou ", " o ", "|", en dash) = o menor (leitura permissiva); varios tokens sem separador = o maior. Relabel de quintoandar-44724880 (staff) e dos 2 casos Linear (senior), com note; heuristica e testes tabulares atualizados.
- ajustes pos-revisao (Opus aprovou com riscos): hifen espacado " - " como separador de faixa de nivel ("Senior-Staff" sem espacos fica adjacente = o maior); "semi-presencial" = hybrid e `presencial` nao casa apos `semi-`; guarda de negacao (not/nao/no/sem/without/never/nunca) nas frases da descricao; `work remotely`/`working remotely` removidos como evidencia; evals/run.ts conta como falsa eliminacao qualquer motivo produzido fora dos esperados; capture.ts remove telefones e docs/sources.md exige revisao manual de PII antes do commit; evals movido para passo apos `pnpm verify` no job product-windows (job separado removido; agregador `ci` sem `evals`, falha do passo derruba product-windows e portanto ci).
- riscos da 2a revisao Opus: negacao sem "no" solto (PT "no modelo hibrido" = "em o"); so "no longer/more/es/hay", `\w+n't`/`n’t` e `non`; janela de negacao para no fim de frase (. ; ! ?), quebra de linha e fim de bloco HTML; `\b` apos `presencial`; scrub de telefones estilo EUA; memory.json: evals e passo do job product-windows (resumo reverificado, demais fatos verdadeiros).
- gates: pnpm verify 180 testes PASS (b3e01b4b4ad7472aa33562de423e982c); unittest PASS; pnpm evals PASS (c06cd8d60ee04d3ba2c789f983ea00d4): workMode 0.923, seniority 1.000, decisao 1.000, falsas eliminacoes 0; rotulos nao alterados. Divergencias restantes legitimas: vtex x2, quintoandar workMode, salario em texto livre do Nubank Toronto.
- tasks: install 5ae6d4ac128c418c9cf0753f957a5cc3; evals antes das heuristicas b9dd5cd8b2de4d2899e765e24cbae49d; rodadas anteriores 5727bb80c1b743c9af3ea12ad7e1caf2 e a3d164758c2c45f6a11d2f4d3f679bfb.

## governance-review-race-2026-12-03

- escopo: governance-review aguarda até 2 min o run governance do HEAD antes de reexecutar; corrige corrida observada no PR #13 (review publicado segundos após o push falhou com "sem run governance").
- delta: .github/workflows/governance-review.yml e manifesto. Sem renomes ou deleções.

## knowledge-shared-memory-2026-12-03

- escopo: memória factual compartilhada por projeto (recall valida só project_id; frescor por hash); grafo segue por branch. Proveniência: decisão do usuário em 03/12/2026.
- delta: scripts/knowledge.py, tests/test_knowledge.py, AGENTS.md, docs/knowledge/index.md, memory.json (sem campo branch; scope automacao_vagas/shared; hashes das 3 fatos conferidos, só environment.contract atualizado por edição do AGENTS.md, resumo reverificado verdadeiro), manifesto. Sem renomes ou deleções.
- tasks: testes e1adb50cf3d446108557bba7e50fea49; sync b490d7777ff242e3bb4e0737717aa334.
## ingest-pipeline-2026-12-03

- escopo: pacote packages/ingest (persistência de vagas descobertas e filtros eliminatórios, offline), migração 0002_job_facts e ADR 0004.
- delta: novos packages/ingest, packages/db/migrations/0002_job_facts.sql, packages/db/tests/upgrade.test.ts, docs/adr/0004-ingest-pipeline.md; alterados journal, schema.ts, transitions.ts (facts opcional), pnpm-lock.yaml, índice e manifesto. Sem renomes ou deleções. Correções da revisão: reavaliação de duplicatas em discovered, zod removido, unique tratado como duplicata, testes adicionais.
- gates: pnpm verify 68 testes, task bb57742f5075478d8f8d202cdc8068f3 SUCCEEDED/0 (revisão: 489246955181400995317c69f606a403 na 1ª rodada).
- local_sync: task d0b37c97ed204b3085549e02c43a34ed SUCCEEDED/0; segundo sync após esta edição.
## profile-loader-2026-12-03

- escopo: pacote packages/profile com loadPreferences (leitura de profile/preferences.json validada por preferencesSchema, erros sem conteúdo do arquivo) e config/preferences.example.json sintético; DEFAULT_PREFERENCES_PATH resolvido pela raiz do repo; .gitignore endurecido (/profile/, **/profile/preferences.*, config/preferences.json, /data/, /artifacts/, /backups/); docs/product.md aponta para profile/preferences.json.
- delta: novos packages/profile (package.json, src/index.ts, tests/profile.test.ts), config/preferences.example.json; .gitignore; docs/product.md (yaml -> json); pnpm-lock.yaml (workspace packages/profile); docs/knowledge/source-manifest.json regenerado. Sem renomes ou deleções.
- task ids: verify 8e45050a8f334976aad896486ae0adb7 FAILED/1 (formatação Biome; corrigida); verify d6309cab3e6049d8be45862384a2944c SUCCEEDED/0 (62 testes); sync 6b6301c70ab04f9887511d50fe3136bc e c07a55fef893473989f4361d1aa32784 SUCCEEDED/0; revisão: verify ffcb499041db41b8ab922f329f6da404 SUCCEEDED/0 (64 testes); sync 30f8c94d7c494aac95f583f84719170e SUCCEEDED/0.
- git check-ignore: profile/preferences.json, packages/profile/profile/preferences.json, config/preferences.json, data/, artifacts/, backups/ ignorados; packages/profile/src/index.ts e config/preferences.example.json não ignorados; git ls-files -ci vazio.
## discovery-real-fields-2026-12-03

- escopo: conectores de descoberta passam a mapear campos reais (Greenhouse first_published e company_name, opção company nos três, locais extras Lever/Ashby, salário e id do Ashby); ADR 0002 atualizado.
- delta: packages/discovery (src, tests, fixtures) e docs/adr/0002-discovery-connectors.md; manifesto regenerado. Nenhum renome ou deleção.
- revisão Opus: ADR (seção Decisão) alinhada ao comportamento atual; company vazia cai no fallback; summaryComponents vazio usa tiers; testes de borda adicionados.
- gates: pnpm verify 74 testes PASS, task d51c50d6e44043eaa4ae83b9a47c4ee6 (verify final; anterior e0e62fe3134b4037ba3e4836a449a099) SUCCEEDED/0 (tentativa anterior 3638e52d457c4ab1b9454bd3cdb8b350 falhou só por formatação biome, corrigida).
- local_sync: task 633032b987594b748af9f9ca8f3c7811 (anterior 30b1cbf0cf74479fb916c1d7316912b3) SUCCEEDED/0 (manifesto regenerado após esta entrada).
## sources-config-2026-12-03

- task_id: sources-config-2026-12-03; escopo: config/sources.json (22 fontes), scripts/smoke_sources.ts (smoke ao vivo, sem persistência) e docs/sources.md.
- delta: novos config/sources.json, scripts/smoke_sources.ts, docs/sources.md; linha na tabela Produto do índice. Nenhum renome ou deleção.
- evidências: smoke task 326dd96a065c4e8cb97560659a4f3d10 SUCCEEDED/0, 22 fontes ok, 0 rejeições.
- correções (revisão Opus): smoke com exit code 1 em erro/rejeição, pausa de 1 s, validação de board e duplicatas sem caixa; docs/sources.md sem exagero de revisão de termos; scripts e config nos gates (tsconfig, biome, lint). pnpm verify task e4cd3bb9c1864a83a0711bd21fd8cfa5 SUCCEEDED/0 (69 testes).
- local_sync: task 43fb7f3cbb644397ab7bff3714771835 SUCCEEDED/0 (manifesto regenerado após esta entrada).

## macos-on-promotion-2026-12-03

- escopo: macOS hospedado exigido só em PRs/pushes para homol e prod e via workflow_dispatch; evidência: anotação "job was not acquired by Runner ... capacity constraints" (check-run 144431478946), validada por revisão Opus.
- delta: .github/workflows/ci.yml, docs/runbooks/delivery.md, manifesto. Sem renomes ou deleções.
- local_sync: task 86d50a4715b14bfea858004a880f3f3c SUCCEEDED/0.

## fix-accents-2026-12-03

- escopo: restaurar acentuação corrompida (`?` no lugar de acentos) em docs; sem mudança de produto ou de redação.
- repo: base_ref 2050501; target_ref: docs/fix-accents.
- delta: 4 docs (docs/bootstrap-report.md, docs/knowledge/index.md, docs/knowledge/sync-log.md, docs/runbooks/development.md) e docs/knowledge/source-manifest.json regenerado; nenhum renome ou deleção; memory.json sem fatos nessas fontes.
- gates: tests Python task ef8f7966534e49f9bcb403725aa5f267 SUCCEEDED/0.
- local_sync: task id do sync final registrado no relatório do commit; manifesto regenerado após esta entrada.
## discovery-connectors-2026-12-03

- task_id: discovery-connectors-2026-12-03; escopo: packages/discovery com conectores Greenhouse, Lever e Ashby, mapeando para RawJob e JobFacts; correções da revisão.
- delta: novos packages/discovery (package.json, src, tests, fixtures) e docs/adr/0002-discovery-connectors.md; linha na tabela Produto do índice; pnpm-lock.yaml. Nenhum renome ou deleção.
- gates: pnpm verify 67 testes PASS, task ab73c318149f415c879f9754e3e21efd SUCCEEDED/0.
- local_sync: task dda40e7c57a04d1c90938f7ca2d26bb7 SUCCEEDED/0.

## scoring-filters-2026-12-03

- task_id: scoring-filters-2026-12-03; escopo: pacote packages/scoring com filtros eliminatórios determinísticos (sem LLM), correções da revisão.
- delta: novos packages/scoring (package.json, src, tests), docs/adr/0003-scoring-filters.md, packages/contracts/tests/job-facts.test.ts; jobFactsSchema/JobFacts em packages/contracts/src/job.ts e index.ts; pnpm-lock.yaml; índice e source-manifest. Nenhum renome ou deleção.
- gates: pnpm verify 58 testes PASS, task ad51dcd2ee8449d6b065801c5c1664e8 SUCCEEDED/0.
- local_sync: tasks 4889ca5626c340e38932955bfd6563e5 e e5bd65a97b4f433bbce94830aa2d5135 (após editar índice) SUCCEEDED/0.
## product-decisions-2026-12-03

- escopo: registrar decisões de produto do usuário (03/12/2026) sem dados pessoais no repositório público.
- provenance: mensagem do usuário com fontes/conectores sob responsabilidade da automação, prioridade remoto, híbrido local, conta de e-mail, piso salarial e bot Telegram pendente.
- base_ref: HEAD no momento do sync (o script registra HEAD, não o merge-base); branch docs/product-decisions sobre dev 1bdd9a3.
- delta: docs/product.md (seção de decisões; limites alinhados ao fluxo de entrega), memory.json (fato product.platform reverificado), manifesto. Sem renomes ou deleções.
- privado: e-mail, piso e localidade só em profile/preferences.yaml (ignorado); git grep sem ocorrências versionadas.
- review: Opus REPROVADO na 1ª rodada (sem entrada no sync-log, "abaixo" → "acima", condição "sob pedido"); corrigido.

## github-delivery-2026-12-03

- task_id: github-delivery-2026-12-03; escopo: repositório GitHub público, CI/CD dev/homol/prod e gates; assumido do Codex por handoff no mesmo checkout.
- provenance: usuário autorizou repo GitHub, CI/CD, revisão por IA, Conventional Commits, commit/push/PR e tornar o repositório público após auditoria.
- repo: base_ref c01ac2e4bddb2c7771702fdb62cef359ac7ff3da (commit inicial vazio reautorado com e-mail noreply; substitui 7c7ef1e, nunca publicado); target_ref: feat/offline-foundation.
- delta: novos .gitattributes, .github/ (workflows ci e governance, template de PR, dependabot, promotion-gates.json), scripts/delivery_gate.py, tests/test_delivery_gate.py, docs/runbooks/delivery.md; AGENTS.md (seção Entrega GitHub, gates), índice e memory.json (fato environment.contract reverificado). Fins de linha normalizados para LF em 4 arquivos; nenhum renome ou deleção.
- audit: candidatos sem segredos/tokens/dados pessoais por padrões; RFC contém só design e nome do autor; caminhos locais C:/Users/Dourado mantidos.
- gates: tests Python 16 PASS, task ca5f903dc82946968f3c3a93aaab64c4 SUCCEEDED/0. Resultados de CI registrados no PR.
- local_sync: task d5b186e6911345f3bafdbb793dbe2dd5 SUCCEEDED/0, 26 fontes; recall contract com hash novo de AGENTS.md.
- decisões posteriores: Copilot ignorou pedidos de revisão no PR #1 (sem licença/cota aparente); usuário autorizou revisão de agente local marcada no HEAD. `ords` era erro de digitação: removido dos gates. CI do PR #1: ci, infra, product Windows/macOS PASS.
- revisão independente (subagente reviewer): 3 bloqueantes corrigidos (DISMISSED, fork promovendo, concorrência); auto-edição do gate pela PR documentada como limitação.
- revisão de gates: 17 testes Python PASS, task 95efca7990f04319a9b5259d0a3d79eb; sync task 989b5e929ca64d479e5eecce97a83d70 SUCCEEDED/0; recall contract OK.
- defeito achado pelo CI Windows: abertura concorrente de banco novo dava SQLITE_BUSY no pragma journal_mode=WAL (SQLite não usa busy_timeout nesse upgrade de lock). Correção: retry limitado só para SQLITE_BUSY; teste concorrente 10/10 local; pnpm verify 40 PASS, task 31e59550322e496f9cbe13fea91cef34.
- pendências: evals inexistentes (bloqueiam promoção); suíte pretendida no lugar de `ords` não informada.

## offline-foundation-2026-12-03

- task_id: offline-foundation-2026-12-03; escopo: executar as duas tarefas do primeiro incremento offline, sem apps ou integrações reais.
- provenance: usuário autorizou continuar e confirmou explicitamente a instalação de dependências locais. Sem autorização para instalação global, commit, push, PR, merge ou deploy.
- repo: orca:7946ba62-e06c-4d3d-adf8-3f22a40759c8; base_ref: 7c7ef1e0f28e86884382e402c98d9cce99c0399e; target_ref: working-tree em feat/offline-foundation. Branch criada localmente para preservar master e todos os arquivos novos; nada foi commitado.
- delta: .gitignore, contrato, README, fontes de produto/arquitetura/padrões/operação/migração, plano e conhecimento reconciliados; novos arquivos de workspace, lockfile, packages/contracts, packages/db, ADR 0001 e evidências. Inventário completo e hashes em .local/offline-foundation/delta.json; baseline local anterior às edições dos documentos. Os arquivos de configuração e teste inicial criados antes da captura foram classificados explicitamente como novos. Nenhuma fonte anterior removida ou renomeada.
- index_scope: somente allowlist existente. Código TypeScript/SQL e lockfile não foram adicionados automaticamente ao índice; recuperar caminhos exatos via rg e usar ADR/evidências como mapa. Sem índice remoto, extração semântica, captura de conversas ou dados pessoais.
- review: uma revisão independente somente leitura, exigida por superpowers:executing-plans/requesting-code-review, encontrou três P2. Correções: journal/DDL sob lock immediate, rejeição de precisão temporal excedente e bloqueio de INSERT OR REPLACE em eventos. Limites da reprodução estão no relatório de aceite. Sem orquestração recursiva.
- gates: pnpm verify PASS, 40 testes, task 9a6900483d7b48f58e5f9cd92686adab SUCCEEDED/0; infraestrutura Python PASS, 10 testes, task fa89263095324543814eea4792e8d448 SUCCEEDED/0; frozen-lockfile PASS, task 6f6882a701074a29ad53c126d7f8bcf6 SUCCEEDED/0.
- installation: dependências restritas ao workspace; Node 24.18.0/pnpm 12.8.1 existentes; sem atualização global. pnpm inicialmente rejeitou opções antigas e depois a idade de Biome 2.6.10. Fixada versão 2.6.9, removidas exceções automáticas e mantido minimumReleaseAgeStrict. Lockfile anterior desta própria tarefa preservado em .local antes de regenerar; nenhuma limpeza ampla de node_modules ou arquivos do usuário.
- local_sync: task 9c9b6545e95c4cf584f0dbf8db7e551e SUCCEEDED/0, 23 fontes, namespace derivado da nova branch. Memória factual teve escopo e fatos revisados contra as fontes antes dos hashes; manifesto conferido contra as fontes reais após sync.
- retrieval_codex: recall contract/offline-core e Graphify offline recuperaram o contrato, produto e relatório novos. Hashes verificados localmente; links relativos, JSON, whitespace, exclusões privadas e preservação de arquivos verificados separadamente do git diff, pois as fontes ainda são untracked.
- retrieval_claude: task d0468709f9a04e98af22bf5ede64f4e8 SUCCEEDED/0; recuperação curta via dois comandos recall, sem persistência de sessão. Primeiro comando combinado com echo foi negado; em seguida os dois comandos exatos autorizados foram executados separadamente. Retornou branch feat/offline-foundation e os três fatos com os mesmos hashes do Codex. Isso valida recuperação, não compatibilidade no Mac.
- KNOW-01: SYNCED. A pendência de recuperação cruzada do registro documental anterior foi resolvida para o contrato e fatos atuais. O sync-log e manifesto continuam excluídos das fontes para evitar autorreferência.
- BOOT-11: instalação, lint, tipos, testes, sync e verificação Claude usaram o supervisor Windows. Git, leituras, metadados públicos do registro npm, pequenas edições e verificações documentais, recall e consulta curta Graphify foram chamadas rápidas fora dele. Sem alegação de proteção do executor nativo ou execução validada no Mac.
- quota: eventos token_count/rate_limits da sessão Codex não foram expostos ao agente; nenhum percentual antigo tratado como atual, nenhuma credencial/transcrição consultada para cotas e nenhum handoff baseado em estimativa.
- result: núcleo offline verificado no Windows. Sem banco pessoal persistente, worker, conclusão de tarefas, IA, Telegram, Gmail, fontes reais ou serviços instalados. Mac, operação contínua e CA-01 a CA-10 permanecem pendentes. Arquivos novos continuam locais e não aparecerão em clone até transferência autorizada.

## rfc-001-adoption-2026-12-03

- task_id: rfc-001-adoption-2026-12-03; escopo: adoção documental do RFC e plano do primeiro incremento offline, com origem Windows e destino Mac.
- provenance: RFC-001 v2 fornecido pelo usuário nesta sessão e autorização “Pode começar por aqui mesmo depois eu migro”. Não se infere autorização para instalação, integrações, commit ou push.
- repo: orca:7946ba62-e06c-4d3d-adf8-3f22a40759c8; branch master; base_ref: 7c7ef1e0f28e86884382e402c98d9cce99c0399e; target_ref: working-tree.
- baseline: inventário e hashes no início da tarefa; cópias locais dos documentos anteriores em .local/rfc-001-adoption/before. Como os arquivos da fundação ainda são novos no Git, git diff sozinho não representa o delta; comparação da sessão em .local/rfc-001-adoption/review.diff e delta.json, incluindo arquivos novos. Nenhuma exclusão ou renome.
- changed_paths: AGENTS.md, README.md, docs/product.md, docs/architecture.md, docs/engineering-standards.md, docs/bootstrap-report.md, docs/runbooks/development.md, docs/knowledge/index.md, docs/knowledge/memory.json, docs/knowledge/source-manifest.json e este log.
- new_paths: docs/RFC-001-v2.md, docs/runbooks/macos-migration.md, docs/superpowers/plans/2026-12-03-offline-foundation.md.
- original_rfc_sha256: 4eaeb3c9c6ea62091e7de3d3198a6d3ac0742d94c642ea790b5201b2d8442ac4; cópia byte a byte, sem alterar o status de proposta do original.
- reconciliation: estado foundation-only preservado como histórico; escopo corrente e ressalvas em product/architecture. Fato environment.contract revisto e hash atualizado; fato product.platform adicionado com fonte. README, índice, notas do bootstrap/runbook e DoD deixam de tratar a ausência de RFC como estado atual.
- checks: git diff --check sem erro; links relativos e whitespace dos Markdown alterados verificados separadamente, pois os arquivos são untracked; hash do RFC conferido; comparação da sessão revisada; nenhuma fonte preexistente removida.
- infrastructure: 10 testes PASS em 9,311 s; supervisor task 1f879af2e5d6497e80db90ec80c927d9, SUCCEEDED/0. Sem nova prova extensa dos clientes ou instalação de ferramentas.
- local_sync: atualização estrutural local concluída; task final 72b2ea35836a40c08c06c4f7c7689f38, SUCCEEDED/0. Uma primeira sincronização foi seguida de correção documental de DoD/padrões e sincronização final. Manifesto com 21 fontes; sem extração semântica ou serviço remoto.
- retrieval: Codex executou recall contract/platform e consulta Graphify CareerOps com budget 600; fontes recuperadas com hashes atuais. CLAUDE.md mantém a importação @AGENTS.md. Recuperação em execução pelo cliente Claude não foi repetida nesta sessão, para não repetir bootstrap; prova cruzada do contrato novo permanece pendente.
- KNOW-01: PARTIAL somente quanto à recuperação cruzada pendente. Sincronização e recuperação locais concluídas. Sem rollback de produto ou repetição automática. Não declarar READY integral desta adoção antes dessa prova.
- BOOT-11: testes e sync usaram o supervisor Windows. Leituras, cópia local do RFC, pequenas edições/verificações documentais, Git, recall e consulta curta Graphify foram chamadas rápidas fora do supervisor; nenhuma alegação de proteção do host ou validação do Mac.
- quotas: nenhuma amostra atual de token_count/rate_limits foi exposta ao agente neste turno; não reutilizar os percentuais históricos como atuais. Nenhuma credencial ou transcrição lida para obter cotas; sem handoff por limiar não aferido.
- limits: aplicação não implementada; comandos pnpm ainda inexistentes; sem instalação, serviço externo, dados pessoais, mudança global, commit, push ou deploy. Compatibilidade e persistência no Mac ainda não testadas.

## bootstrap-2026-12-03-ready

- task_id: bootstrap-2026-12-03-ready; escopo: ambiente pronto para iniciar desenvolvimento.
- repo: orca:7946ba62-e06c-4d3d-adf8-3f22a40759c8; branch master; ambiente local.
- base_ref: 7c7ef1e0f28e86884382e402c98d9cce99c0399e; target_ref: working-tree, ainda sem commit autorizado.
- delta: arquivos novos de contratos/docs/configuração local, scripts e testes; atualizações da fundação anterior. Nenhuma alteração de produto, commit ou deleção de fonte preexistente do usuário.
- changed_paths: listagem completa obtida por git ls-files --others --exclude-standard, pois todos os arquivos desta preparação ainda são novos. Configuração .claude/settings.local.json está excluída do Git e da indexação.
- index_backend: local-document-map-v2, memória factual com proveniência, Graphify 0.9.124 estrutural local.
- indexed_at: 2026-12-03; status: SYNCED após verificações finais.
- evidence: dez testes PASS via supervisor; consultas reais nos dois clientes; idempotência das fontes/grafo; atualização após renome/exclusão em fixture; isolamento e hashes.

Consulta cruzada retornou environment.contract e o mesmo hash de AGENTS.md. Graphify retornou supervise() para ambos. O manifesto lista apenas fontes permitidas e seus hashes; não inclui a si próprio, este log ou .local. Os documentos são fontes da working tree, não são apresentados como já commitados.

As provas de isolamento incluem dois repositórios temporários, outra branch rejeitada, memória desatualizada rejeitada e junction para .local rejeitada. A memória selecionada não captura conversas. Configurações de clientes são registradas pelo relatório, sem indexação de seu conteúdo potencialmente privado.

Atualização: python scripts/knowledge.py sync. Recuperação: python scripts/knowledge.py recall contract; caminho do grafo em .local/knowledge/current.json. Sem daemon/agendamento oculto. O gate do contrato exige executar o sync ao encerrar mudanças relevantes.

Pendências do ambiente selecionado: nenhuma. Requisitos/stack de produto permanecem no documento de produto para a próxima demanda. Componentes opcionais não selecionados não são apresentados como instalados ou testados.

## Histórico

A primeira entrega deste mesmo dia preparou apenas contratos e mapa local v1, com resultado geral PARTIAL. Seu relatório anterior está preservado em .local/bootstrap-complete/before-final-docs/docs/bootstrap-report.md. Esta complementação substitui a prontidão anterior após executar as validações faltantes; não altera retroativamente seus resultados.

## 03/12/2026 — bootstrap Mac mini M4

Delta sobre `ddd76ae` (branch `chore/macos-bootstrap`): supervisor POSIX em `scripts/task_runner.py`, testes Python portáveis, matriz `infra` no CI, `.node-version`, runbooks, `docs/bootstrap-report.md` (seção Mac) e `docs/rfc-gap-analysis.md`. Grafo e `.local/knowledge` regenerados no Mac, sem ponteiros do Windows. Recall de `environment.contract` conferido no Claude e no Codex. Estado: SYNCED, confiança verified.
## 03/12/2026 — perfil mestre (feat/master-profile)

Delta sobre `dev`: `masterProfileSchema` e `evidenceIndex` em `packages/contracts/src/master-profile.ts`, `loadMasterProfile` em `packages/profile`, exemplo sintético em `config/master_profile.example.json`, divergência JSON registrada em `docs/product.md`. Perfil real permanece em `profile/` (fora do Git, não indexado). Estado: SYNCED, confiança verified.

## 03/12/2026 — fatia ponta a ponta (feat/e2e-mvp)

Delta sobre `dev`: ADR 0005; migrações 0003/0004 (artifacts, approvals, actions, heartbeats, score, detail); `assessFit` com rubrica e filtro de cargo (`config/scoring.json`); pacotes llm, writer, cv, draft, secrets, executor; apps bot e dashboard; scripts pipeline, bot, dashboard, telegram_setup, score_pending, draft_one; runbook de operação. Ciclo real no Mac: 1.017 vagas pontuadas, 8 acima do corte, 1 rascunho com 0 violações de fidelidade. Estado: SYNCED, confiança verified.

Correção 03/12/2026 21:34: o primeiro envio de teste ficou em Rascunhos do Mail.app (mensagem invisível e sem remetente) embora o executor registrasse sucesso. A ação foi recolocada na fila uma única vez, com backup do banco em `.local/data/careerops.before-resend.sqlite`; o executor agora define remetente, abre a mensagem e falha se `send` não confirmar. Reenvio verificado em "E-mails enviados".

## 03/12/2026 — fontes brasileiras, portais, alertas por e-mail, PWA

Delta sobre `feat/e2e-mvp`: dashboard em português com aba Vagas e detalhe; cards do Telegram em português (HTML); filtro onlyBrazil com fontes nacionais (ADR 0007); conectores gupy, coodesh, trampos e email-alerts (tier 3, Mail.app); bloqueio de cargos de entrada; PWA (manifest, service worker sem cache de dados, ícones) e novo visual; aviso de troca de URL do túnel. Estado: SYNCED, confiança verified.

## 03/12/2026 — corte 0,65, botão do painel, candidatura manual, SMTP

Delta: corte 0,65 com promoção `below_threshold→scored`; POST `/api/applications/:id/prepare` (única escrita do painel, sessão + Origin); bot prepara pedidos do painel com claim otimista; estado `submitted_manually` (migração 0005); envio headless via SMTP do Gmail (fallback Mail.app, que não envia com a tela bloqueada — verificado). Backup do banco antes da migração em `.local/data/careerops.before-0005.sqlite`. Estado: SYNCED, confiança verified.

## 03/12/2026 — assistente de candidatura

Delta: pacote `packages/apply` (Playwright 1.60.0, guarda `isFinalSubmit`, adaptadores gupy/programathor/generic), integração no sweep do bot (evento `assistant`, `sendPhoto`), scripts `browser_login.ts` e `assist_url.ts`, ADR 0008 e seção no runbook de operação. Índice não alterado além deste registro. Estado: SYNCED, confiança verified.
