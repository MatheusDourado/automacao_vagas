> Registro histórico do bootstrap Windows. A autorização posterior de 03/12/2026 para começar a fundação do produto está em [produto](product.md). As referências abaixo a requisitos/stack ainda não definidos descrevem o momento do bootstrap; não substituem o escopo atual. Nenhuma prova de compatibilidade no Mac foi executada.

# Ambiente configurado ? valida??o final de 03/12/2026

**READY para iniciar o desenvolvimento neste computador.** Escopo confirmado pelo usu?rio na complementa??o: configurar e validar o ambiente. A aplica??o continua sem requisitos/stack aprovados e n?o foi implementada. Essa decis?o pertence ? pr?xima demanda, n?o ? uma falha das ferramentas.

## O que est? operacional

- Contrato comum `AV-FOUNDATION-2.2` em AGENTS.md, importado pelo CLAUDE.md.
- Claude Code 2.1.335, Codex CLI 0.167.2 e Orca 1.4.255 iniciaram comandos reais neste projeto.
- Superpowers 7.0.2, Ponytail 5.3.3 e Caveman 5.1.0 foram carregados nos dois clientes. Claude usou Skill tool; Codex leu os SKILL.md do cat?logo e aplicou as regras solicitadas.
- Context7 resolveu Node.js e consultou documenta??o em ambos. Nenhum servidor duplicado foi instalado.
- RTK 1.3.0 preservou erros e reduziu a sa?da medida de git status de 257 para 105 bytes; isso n?o ? uma medi??o de tokens nem benchmark de economia.
- Supervisor local com deadline externo ao comando, conten??o da ?rvore pelo Windows Job Object, logs, cancelamento, c?digos de sa?da e detec??o de supervisor desaparecido.
- Graphify 0.9.124 extrai estrutura local determin?stica de scripts, testes e Markdown permitido, sem LLM, embeddings ou upload.
- Mem?ria factual comum com fonte e hash, isolamento por projeto/branch, rejei??o de fonte desatualizada e de links/junctions para conte?do exclu?do.
- Comandos de teste e atualiza??o do conhecimento est?o no [runbook](runbooks/development.md).

## Configura??o efetiva e seguran?a

`.claude/settings.json` cont?m apenas as permiss?es necess?rias de Context7 e desativa Claude-Mem/auto memory para este projeto. A ?ltima prova detectou que o CLI -p n?o aplica permiss?es versionadas antes do workspace trust. Foi criada tamb?m `.claude/settings.local.json`, exclu?da do Git, com as duas mesmas permiss?es espec?ficas de documenta??o. A nova chamada funcionou sem conceder MCP por --allowedTools, com `permission_denials=[]`.

Isso segue o comportamento oficial de [permiss?es e confian?a do workspace](https://code.claude.com/docs/en/permissions#project-allow-rules-and-workspace-trust). Em outro computador, confiar interativamente neste projeto permite aplicar as permiss?es versionadas; a sobreposi??o local pertence a esta m?quina.

O plugin Claude-Mem do Codex j? estava desativado e foi preservado. N?o foi habilitada captura ampla de sess?es nem usado backend compartilhado entre projetos. A mem?ria selecionada ? `docs/knowledge/memory.json`, expl?cita e audit?vel, em vez de um coletor autom?tico de conversas.

N?o foram alteradas configura??es globais nesta complementa??o. Sem instala??o/atualiza??o de depend?ncias globais, eleva??o, commit, push, merge ou deploy. Configura??es e relat?rio anterior preservados em `.local/bootstrap-complete/before-final-docs/`. N?o houve escolha de stack de aplica??o.

## Provas executadas

**Su?te final: 10 testes, PASS**, exit 0, executada pelo pr?prio supervisor na tarefa `d569412fff97426bb0f816579fd652c5`. Inclui:

1. Comandos curtos, erros com exit 7, progresso e sil?ncio saud?vel.
2. Timeout real com processo filho encerrado; nova tarefa bem-sucedida depois.
3. Cancelamento expl?cito e detec??o UNKNOWN ap?s t?rmino for?ado do supervisor.
4. IDs inv?lidos rejeitados, sem acesso fora do diret?rio de tarefas.
5. Atualiza??o idempotente, exclus?o de .env/.local e remo??o de arquivos antigos do staging.
6. Separa??o de projetos, rejei??o de outra branch e de fonte com hash alterado.
7. Junction real para pasta privada n?o indexada.
8. Graphify atualizado ap?s renomear arquivo e excluir s?mbolo, sem refer?ncia obsoleta.

Depois de corrigir uma falha de compartilhamento de arquivos do Windows, a su?te espec?fica do supervisor passou cinco vezes consecutivas. A corre??o aplica tentativas limitadas de leitura/substitui??o at?mica; n?o esconde erros persistentes.

Revis?o independente encontrou dois problemas P2: estado pendurado ap?s falha do supervisor e poss?vel indexa??o via junction. Ambos foram corrigidos com regress?es. Segunda revis?o: nenhum achado acion?vel nas corre??es.

## Integra??o nos clientes

| Cliente | Resultado observado |
|---|---|
| Claude | Skills carregadas; recall e grafo consultados; tarefa gerenciada `ac725378f0bc4dc2b16f11869b33e1f6` SUCCEEDED/0 e log AV_MANAGED_COMMAND_OK; Context7 final com permiss?es persistidas, tarefa `ef1dc636c6d5415b96ae034f12420331`, sem nega??es |
| Codex | Skills lidas; recall e grafo consultados; Context7 real; tarefa gerenciada `2b730279604347a487db858036018bca` SUCCEEDED/0 e log AV_MANAGED_COMMAND_OK; smoke final `26aed3ec6d35405c96e06f1536fc8c44` SUCCEEDED/0 |
| Orca | Terminal pr?prio iniciou supervisor; tarefa `0ea97e0cb3b74b14b8c577e83a68b13d` SUCCEEDED/0 e log AV_MANAGED_COMMAND_OK |

Ambos recuperaram o fato `environment.contract`, project_id `orca:7946ba62-e06c-4d3d-adf8-3f22a40759c8` e SHA-256 da fonte AGENTS.md `e6bc5a4f545181e13a1a08ad2cf896cb6a0499450d1c648343ad6f6ef222d594`. Ambos localizaram `supervise()` em `scripts/task_runner.py` pelo mesmo grafo. Os resultados foram limitados por or?amento, sem carregar o corpus inteiro.

A prote??o de shell vale **somente para comandos iniciados por scripts/task_runner.py**. N?o foi substitu?do o executor nativo do host. Cancelamento/timeout encerram for?adamente o Job Object; inspecionar artefatos antes de retomar comandos n?o idempotentes. O supervisor est? validado para Windows/Python 3.14.6 desta m?quina, inclusive quando iniciado pelo Git Bash do Orca.

## Gates de prontid?o do ambiente

| Gate | Resultado | Evid?ncia |
|---|---|---|
| BOOT-01 | PASS | Invent?rio, Git/branch/worktree e preserva??o |
| BOOT-02 | PASS | Claude inicia e carrega contrato/skills |
| BOOT-03 | PASS | Codex inicia e carrega contrato/skills |
| BOOT-04 | PASS no backend selecionado | Mem?ria factual, isolamento e consultas cruzadas; grafo local consult?vel |
| BOOT-05 | PASS | Context7 resolve + query reais nos dois clientes |
| BOOT-06 | PASS | Git e RTK exit 0; falha exit 128 com mensagem recuper?vel |
| BOOT-07 | PASS infraestrutura | 10 testes e comandos reproduz?veis; build/lint do produto N/A |
| BOOT-08 | PASS escopo local | Exclus?es, junctions, fontes permitidas, configura??es espec?ficas |
| BOOT-09 | PASS | Idempot?ncia, renomes/dele??es e rollback de arquivos novos em fixture |
| BOOT-10 | PASS funda??o de ambiente | Escopo e limites documentados; requisitos/arquitetura de produto n?o fazem parte desta prepara??o |
| BOOT-11 | PASS fluxo gerenciado | Deadline, logs, ?rvore encerrada, cancelamento, retomada e perda do supervisor |
| KNOW-01 | SYNCED | Fontes permitidas, mem?ria, grafo e consultas cruzadas reconciliados |

T01?T04, T06, T08, T14?T16: PASS nos escopos acima. T09/T10: PASS para mem?ria factual selecionada; captura Claude-Mem n?o selecionada. T05/T07/T11 especializados/T13: N/A, pois Context Mode, Serena, MCPs de produto e orquestra??o de produ??o n?o est?o ativados. T12: exclus?es/isolamento/IDs testados; n?o se alega valida??o universal de todas as permiss?es dos hosts.

`BOOT-READY`, `SHELL-READY` no fluxo gerenciado, `KNOW-READY` no backend selecionado e `DELIVERY-READY` desta prepara??o: **READY**. Isso n?o autoriza funcionalidades, acesso a servi?os de vagas ou deploy antes de definir seu escopo.

## Componentes n?o selecionados

Context Mode/Serena n?o s?o necess?rios para esta base pequena. Claude-Mem autom?tico, Cognee, vetores e mem?ria remota n?o s?o necess?rios ? mem?ria factual isolada. MCPs de banco/browser/mobile/Sentry e harnesses alternativos dependem de uma stack/uso concreto; ficam desativados. N?o foram instalados todos os itens do cat?logo, conforme v2.2-05. O manifesto administrativo registra essas decis?es.

## Consumo e refer?ncias

?ltima amostra desta entrega: 2026-12-03T14:12:23.635Z; cota Codex prim?ria **29%**, semanal **4%**. Limite de 70% n?o ultrapassado; sem handoff. As chamadas Claude Opus medium foram testes, n?o transfer?ncia de responsabilidade. Logs/uso detalhado ficam apenas em `.local/bootstrap-complete/` e `.local/tasks/`; sem transcri??es no conhecimento. Sem baseline A/B ou promessa de economia de tokens.

Contrato original preservado fora do projeto em `C:/Users/Dourado/ai-dev-toolkit/contracts/`. Vibe Coding Toolkit fixado na revis?o `7ef68dd7b00ddfc5cd464458855e4ab66dd2128f` (MIT), consultado seletivamente como refer?ncia, sem executar instaladores upstream. Documenta??o prim?ria consultada: [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [Claude memory](https://code.claude.com/docs/en/memory) e [Microsoft Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects).

Relat?rios e manifesto administrativos em `C:/Users/Dourado/ai-dev-toolkit/projects/automacao_vagas/`. O [runbook](runbooks/development.md) descreve rollback e limites operacionais. N?o foram criados testes, build ou banco de uma aplica??o inexistente.
