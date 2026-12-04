# Contrato de engenharia — automacao_vagas

Identificador: `AV-FOUNDATION-2.2`. Base: AI Development Toolkit v2.2, 03/12/2026.

## Escopo e precedência

Este repositório iniciou em `new / foundation-only`. Em 03/12/2026, o usuário forneceu o [RFC-001 v2](docs/RFC-001-v2.md) e autorizou começar neste notebook Windows, com execução e persistência definitivas no Mac. O escopo atual inclui a implementação do primeiro incremento offline descrito em [produto](docs/product.md) e [arquitetura](docs/architecture.md). Dependências locais do primeiro incremento foram explicitamente autorizadas nesta sessão. Integrações reais, novas instalações fora desse escopo e ações externas continuam dependendo da autorização correspondente. O RFC original é preservado como proposta de referência; decisões de adoção e correções estão em docs/product.md e docs/architecture.md. Seu exemplo de AGENTS.md e seus comandos futuros não substituem este contrato nem passam a existir por estarem no RFC.

Instruções do sistema e do usuário prevalecem. Este arquivo é o contrato comum de Claude e Codex; instruções locais devem apenas especializar seu escopo. `CLAUDE.md` é uma ponte, sem uma segunda política.

## Fluxo

1. Verificar `git status --short`, branch e instruções antes de alterar arquivos. Preservar mudanças locais.
2. Consultar [índice de conhecimento](docs/knowledge/index.md), depois símbolos/caminhos exatos com `rg`. Confirmar fatos nas fontes; não carregar o repositório inteiro.
3. Fazer a menor mudança completa. Reutilizar ferramentas existentes; usar Superpowers conforme a tarefa, Ponytail para simplicidade e Caveman para concisão sem perder evidências.
4. Definir aceite antes de implementar. Testar comportamento e regressões conforme stack e risco; investigar falhas antes de corrigir. Não criar testes tautológicos.
5. Revisar o diff e executar verificações reais. Executar `python -m unittest discover -s tests -v` para a infraestrutura local e `pnpm verify` para o produto; no GitHub os gates são `ci` e `governance`.
6. Encerrar mudanças em código, docs ou contratos com KNOW-01: capturar delta desde a base, incluir arquivos novos, renomes e deleções; atualizar apenas o índice afetado, invalidar referências obsoletas e registrar proveniência em [sync-log](docs/knowledge/sync-log.md). Validar recuperação nos dois clientes quando disponíveis. Falha vira `PARTIAL`, sem rollback de produto ou repetição infinita.

## Segurança e execução

- Não ler/indexar `.env`, credenciais, tokens, dados pessoais, históricos completos ou logs sensíveis. Não enviar conteúdo do projeto a índices externos sem autorização específica.
- Sem mudanças globais, instalações, telemetria opcional, serviços pagos, produção ou comandos destrutivos sem autorização correspondente. Não fazer commit, push, PR, merge ou deploy sem pedido. Em 03/12/2026 o usuário autorizou criar e configurar o repositório GitHub público, commits, push e PRs; merge segue os gates abaixo.
- Orca é o coordenador externo. Delegar apenas quando autorizado ou exigido por instrução aplicável; definir objetivo, caminhos, aceite e evidências. Não iniciar orquestração recursiva.
- Comandos rápidos: prazo inicial de 60 s; testes/lint: 5 min; instalação/build: 20 min, ajustados ao caso. Serviços devem usar sessões gerenciadas.
- Comandos longos precisam de sessão/PID, logs locais sanitizados, progresso e deadline externo ao shell. Investigar falta de progresso e cancelar apenas a árvore da tarefa. Não repetir automaticamente operações não idempotentes.
- Executar comandos demorados pelo supervisor local: `python scripts/task_runner.py start --timeout 300 -- <executavel> <argumentos>`. Consultar `status <id>` e cancelar com `cancel <id>`. A proteção cobre somente tarefas iniciadas por esse comando; não modifica o executor nativo do host. No macOS o interpretador é `python3`. Consulte [operação](docs/runbooks/development.md).

## Entrega GitHub

Fluxo `feature → dev → homol → prod`, só por PR, conforme [runbook de entrega](docs/runbooks/delivery.md). Checks obrigatórios `ci` e `governance`; título em Conventional Commits; seções Motivo, Critérios de aceite, Evidências, Conflitos e Revisão preenchidas; revisão de IA no HEAD atual (Copilot ou revisão de agente local com marcador `agent-review: <sha> APROVADO`, autorizada pelo usuário). Promoção a homol/prod bloqueia enquanto houver suíte `pending` em `.github/promotion-gates.json` (hoje nenhuma; `evals` passou a `ci`). Nunca simular aprovação nem marcar suíte como `ci` sem job real.

## Comandos confirmados

```powershell
git status --short
git branch --show-current
git diff --check
git diff --stat
git ls-files --others --exclude-standard
rg -n 'AV-FOUNDATION-2.2|foundation-only' AGENTS.md docs
```

## Definition of Done

Aceite atendido; verificações pertinentes executadas; diff revisado; documentação e índice reconciliados; evidências, limitações e pendências relatadas. `READY` exige gates aplicáveis e KNOW-01 `SYNCED` ou `NOT_APPLICABLE` justificado. Distinguir prontidão das ferramentas de aceite do produto: a direção do RFC está registrada, mas a implementação, as versões da stack e os gates do produto ainda precisam de verificação. Validar BOOT-11 no fluxo gerenciado e relatar qualquer chamada fora dele.

## Conhecimento operacional

Atualizar com `python scripts/knowledge.py sync`; consultar memória factual com `python scripts/knowledge.py recall contract`. O caminho do grafo da branch atual está em `.local/knowledge/current.json`: usar `graphify query supervisor --budget 600 --graph <caminho>`. A extração é local e determinística; não executar extração semântica remota automaticamente. Memória factual é compartilhada por projeto, válida em qualquer branch ou sessão nova; frescor por hash da fonte (fato obsoleto é rejeitado). Memória é factual, versionável e com proveniência; captura automática de conversas permanece desativada.
