# Bootstrap Mac mini M4 — 03/12/2026

**Status: READY para desenvolvimento em dry-run no Mac.** Modo `adopt`: projeto existente clonado do GitHub, sem reconstrução. Não há banco, perfil ou artefatos pessoais a migrar (ver [migração](runbooks/macos-migration.md)); a fase de dados é NOT_APPLICABLE até existirem.

## Ambiente

| Item | Versão/estado |
|---|---|
| macOS | 26.4.1 (25E253), arm64, zsh, FileVault ligado |
| Node | 24.23.0 via fnm (padrão do usuário); `.node-version` = 24 para troca automática; Node 24.14 do sistema em /usr/local preservado |
| pnpm | 12.8.1 via Corepack (`corepack enable pnpm`) |
| Python | 3.15.0 (Homebrew); `/usr/bin/python3` 3.9.6 também executa os scripts |
| Git / gh | 2.50.1; gh autenticado |
| Claude Code / Codex / Orca | 2.1.332 / 0.172.0 / 1.4.254 |
| Graphify / rg / pdftotext | 0.9.124 / presente / 26.07.0 |
| Ausentes, adiados | Typst (Entrega 2), ngrok (ADR de acesso remoto), browsers Playwright do projeto |

Riscos: disco com ~7 GB livres; `sqlite3` no PATH resolve para o Android SDK (usar `/usr/bin/sqlite3` 3.51).

## Gates

| Gate | Resultado | Evidência |
|---|---|---|
| B0 Discovery | PASS | Repositório local do Orca estava vazio; remote `origin` adicionado, branch `dev` rastreando `origin/dev` (`ddd76ae`). `main` local vazio preservado. |
| B1 Environment | PASS | `pnpm install --frozen-lockfile --state-dir .local/pnpm-state` sem alterar lockfile. |
| B2 Foundation | PASS | `pnpm verify`: lint, typecheck e 212 testes, exit 0. `pnpm evals`: PASS. AGENTS.md/CLAUDE.md preservados. |
| B3 Knowledge | PASS | `knowledge.py sync` regenerou grafo local (246 nós). Recall de `environment.contract` igual no Claude e no Codex (mesmo hash). `graphify query supervise` localizou `scripts/task_runner.py`. |
| B4 Agents | PASS | Nenhum componente novo instalado; skills e MCPs existentes reutilizados. |
| B5 Quality & Shell (BOOT-11) | PASS | Supervisor portado para POSIX (grupo de processos, SIGTERM→SIGKILL). 17 testes Python PASS; `test_task_runner` 5× sem falha. Pelo supervisor: `pnpm verify` SUCCEEDED/0; comando travado com neto TIMED_OUT/-15 sem processo órfão. |
| B6 Handoff | PASS | Este relatório e [análise de lacunas](rfc-gap-analysis.md). |

Limites do supervisor no macOS: não há equivalente a kill-on-close; se o próprio supervisor for morto, o grupo do comando sobrevive e o status vira UNKNOWN. Processos que chamam `setsid` escapam do grupo. A proteção cobre apenas comandos iniciados por `scripts/task_runner.py`. A verificação de vida usa `ps -o lstart` (resolução de 1 s).

## Alterações e rollback

Branch `chore/macos-bootstrap`: `scripts/task_runner.py`, testes Python, matriz `infra` Windows+macOS no CI, `.node-version`, runbooks, este relatório e a análise de lacunas. Rollback: descartar a branch. Globais: Node 24.23.0 instalado pelo fnm e definido como padrão (`fnm default system` reverte); shims do pnpm pelo Corepack (`corepack disable pnpm`).

Não feito: LaunchAgents, `pmset`, Keychain/OAuth, túnel remoto, Typst, Playwright. Dependem das entregas correspondentes e de autorização.

---

> Registro histórico do bootstrap Windows. A autorização posterior de 03/12/2026 para começar a fundação do produto está em [produto](product.md). As referências abaixo a requisitos/stack ainda não definidos descrevem o momento do bootstrap; não substituem o escopo atual. Nenhuma prova de compatibilidade no Mac foi executada.

# Ambiente configurado — validação final de 03/12/2026

**READY para iniciar o desenvolvimento neste computador.** Escopo confirmado pelo usuário na complementação: configurar e validar o ambiente. A aplicação continua sem requisitos/stack aprovados e não foi implementada. Essa decisão pertence à próxima demanda, não é uma falha das ferramentas.

## O que está operacional

- Contrato comum `AV-FOUNDATION-2.2` em AGENTS.md, importado pelo CLAUDE.md.
- Claude Code 2.1.335, Codex CLI 0.167.2 e Orca 1.4.255 iniciaram comandos reais neste projeto.
- Superpowers 7.0.2, Ponytail 5.3.3 e Caveman 5.1.0 foram carregados nos dois clientes. Claude usou Skill tool; Codex leu os SKILL.md do catálogo e aplicou as regras solicitadas.
- Context7 resolveu Node.js e consultou documentação em ambos. Nenhum servidor duplicado foi instalado.
- RTK 1.3.0 preservou erros e reduziu a saída medida de git status de 257 para 105 bytes; isso não é uma medição de tokens nem benchmark de economia.
- Supervisor local com deadline externo ao comando, contenção da árvore pelo Windows Job Object, logs, cancelamento, códigos de saída e detecção de supervisor desaparecido.
- Graphify 0.9.124 extrai estrutura local determinística de scripts, testes e Markdown permitido, sem LLM, embeddings ou upload.
- Memória factual comum com fonte e hash, isolamento por projeto/branch, rejeição de fonte desatualizada e de links/junctions para conteúdo excluído.
- Comandos de teste e atualização do conhecimento estão no [runbook](runbooks/development.md).

## Configuração efetiva e segurança

`.claude/settings.json` contém apenas as permissões necessárias de Context7 e desativa Claude-Mem/auto memory para este projeto. A última prova detectou que o CLI -p não aplica permissões versionadas antes do workspace trust. Foi criada também `.claude/settings.local.json`, excluída do Git, com as duas mesmas permissões específicas de documentação. A nova chamada funcionou sem conceder MCP por --allowedTools, com `permission_denials=[]`.

Isso segue o comportamento oficial de [permissões e confiança do workspace](https://code.claude.com/docs/en/permissions#project-allow-rules-and-workspace-trust). Em outro computador, confiar interativamente neste projeto permite aplicar as permissões versionadas; a sobreposição local pertence a esta máquina.

O plugin Claude-Mem do Codex já estava desativado e foi preservado. Não foi habilitada captura ampla de sessões nem usado backend compartilhado entre projetos. A memória selecionada é `docs/knowledge/memory.json`, explícita e auditável, em vez de um coletor automático de conversas.

Não foram alteradas configurações globais nesta complementação. Sem instalação/atualização de dependências globais, elevação, commit, push, merge ou deploy. Configurações e relatório anterior preservados em `.local/bootstrap-complete/before-final-docs/`. Não houve escolha de stack de aplicação.

## Provas executadas

**Suíte final: 10 testes, PASS**, exit 0, executada pelo próprio supervisor na tarefa `d569412fff97426bb0f816579fd652c5`. Inclui:

1. Comandos curtos, erros com exit 7, progresso e silêncio saudável.
2. Timeout real com processo filho encerrado; nova tarefa bem-sucedida depois.
3. Cancelamento explícito e detecção UNKNOWN após término forçado do supervisor.
4. IDs inválidos rejeitados, sem acesso fora do diretório de tarefas.
5. Atualização idempotente, exclusão de .env/.local e remoção de arquivos antigos do staging.
6. Separação de projetos, rejeição de outra branch e de fonte com hash alterado.
7. Junction real para pasta privada não indexada.
8. Graphify atualizado após renomear arquivo e excluir símbolo, sem referência obsoleta.

Depois de corrigir uma falha de compartilhamento de arquivos do Windows, a suíte específica do supervisor passou cinco vezes consecutivas. A correção aplica tentativas limitadas de leitura/substituição atômica; não esconde erros persistentes.

Revisão independente encontrou dois problemas P2: estado pendurado após falha do supervisor e possível indexação via junction. Ambos foram corrigidos com regressões. Segunda revisão: nenhum achado acionável nas correções.

## Integração nos clientes

| Cliente | Resultado observado |
|---|---|
| Claude | Skills carregadas; recall e grafo consultados; tarefa gerenciada `ac725378f0bc4dc2b16f11869b33e1f6` SUCCEEDED/0 e log AV_MANAGED_COMMAND_OK; Context7 final com permissões persistidas, tarefa `ef1dc636c6d5415b96ae034f12420331`, sem negações |
| Codex | Skills lidas; recall e grafo consultados; Context7 real; tarefa gerenciada `2b730279604347a487db858036018bca` SUCCEEDED/0 e log AV_MANAGED_COMMAND_OK; smoke final `26aed3ec6d35405c96e06f1536fc8c44` SUCCEEDED/0 |
| Orca | Terminal próprio iniciou supervisor; tarefa `0ea97e0cb3b74b14b8c577e83a68b13d` SUCCEEDED/0 e log AV_MANAGED_COMMAND_OK |

Ambos recuperaram o fato `environment.contract`, project_id `orca:7946ba62-e06c-4d3d-adf8-3f22a40759c8` e SHA-256 da fonte AGENTS.md `e6bc5a4f545181e13a1a08ad2cf896cb6a0499450d1c648343ad6f6ef222d594`. Ambos localizaram `supervise()` em `scripts/task_runner.py` pelo mesmo grafo. Os resultados foram limitados por orçamento, sem carregar o corpus inteiro.

A proteção de shell vale **somente para comandos iniciados por scripts/task_runner.py**. Não foi substituído o executor nativo do host. Cancelamento/timeout encerram forçadamente o Job Object; inspecionar artefatos antes de retomar comandos não idempotentes. O supervisor está validado para Windows/Python 3.14.6 desta máquina, inclusive quando iniciado pelo Git Bash do Orca.

## Gates de prontidão do ambiente

| Gate | Resultado | Evidência |
|---|---|---|
| BOOT-01 | PASS | Inventário, Git/branch/worktree e preservação |
| BOOT-02 | PASS | Claude inicia e carrega contrato/skills |
| BOOT-03 | PASS | Codex inicia e carrega contrato/skills |
| BOOT-04 | PASS no backend selecionado | Memória factual, isolamento e consultas cruzadas; grafo local consultável |
| BOOT-05 | PASS | Context7 resolve + query reais nos dois clientes |
| BOOT-06 | PASS | Git e RTK exit 0; falha exit 128 com mensagem recuperável |
| BOOT-07 | PASS infraestrutura | 10 testes e comandos reproduzíveis; build/lint do produto N/A |
| BOOT-08 | PASS escopo local | Exclusões, junctions, fontes permitidas, configurações específicas |
| BOOT-09 | PASS | Idempotência, renomes/deleções e rollback de arquivos novos em fixture |
| BOOT-10 | PASS fundação de ambiente | Escopo e limites documentados; requisitos/arquitetura de produto não fazem parte desta preparação |
| BOOT-11 | PASS fluxo gerenciado | Deadline, logs, árvore encerrada, cancelamento, retomada e perda do supervisor |
| KNOW-01 | SYNCED | Fontes permitidas, memória, grafo e consultas cruzadas reconciliados |

T01–T04, T06, T08, T14–T16: PASS nos escopos acima. T09/T10: PASS para memória factual selecionada; captura Claude-Mem não selecionada. T05/T07/T11 especializados/T13: N/A, pois Context Mode, Serena, MCPs de produto e orquestração de produção não estão ativados. T12: exclusões/isolamento/IDs testados; não se alega validação universal de todas as permissões dos hosts.

`BOOT-READY`, `SHELL-READY` no fluxo gerenciado, `KNOW-READY` no backend selecionado e `DELIVERY-READY` desta preparação: **READY**. Isso não autoriza funcionalidades, acesso a serviços de vagas ou deploy antes de definir seu escopo.

## Componentes não selecionados

Context Mode/Serena não são necessários para esta base pequena. Claude-Mem automático, Cognee, vetores e memória remota não são necessários — memória factual isolada. MCPs de banco/browser/mobile/Sentry e harnesses alternativos dependem de uma stack/uso concreto; ficam desativados. Não foram instalados todos os itens do catálogo, conforme v2.2-05. O manifesto administrativo registra essas decisões.

## Consumo e referências

Última amostra desta entrega: 2026-12-03T14:12:23.635Z; cota Codex primária **29%**, semanal **4%**. Limite de 70% não ultrapassado; sem handoff. As chamadas Claude Opus medium foram testes, não transferência de responsabilidade. Logs/uso detalhado ficam apenas em `.local/bootstrap-complete/` e `.local/tasks/`; sem transcrições no conhecimento. Sem baseline A/B ou promessa de economia de tokens.

Contrato original preservado fora do projeto em `C:/Users/Dourado/ai-dev-toolkit/contracts/`. Vibe Coding Toolkit fixado na revisão `7ef68dd7b00ddfc5cd464458855e4ab66dd2128f` (MIT), consultado seletivamente como referência, sem executar instaladores upstream. Documentação primária consultada: [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [Claude memory](https://code.claude.com/docs/en/memory) e [Microsoft Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects).

Relatórios e manifesto administrativos em `C:/Users/Dourado/ai-dev-toolkit/projects/automacao_vagas/`. O [runbook](runbooks/development.md) descreve rollback e limites operacionais. Não foram criados testes, build ou banco de uma aplicação inexistente.
