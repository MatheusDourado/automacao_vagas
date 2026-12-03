> Atualização de escopo em 03/12/2026: [produto](../product.md), [plano offline](../superpowers/plans/2026-12-03-offline-foundation.md) e [continuidade no Mac](macos-migration.md). pnpm verify/test/typecheck/lint estão implementados; outros comandos do RFC são futuros; o supervisor abaixo continua exclusivo do Windows.

# Operação do ambiente

## Clientes e gates

Abrir uma nova sessão Claude ou Codex na raiz do projeto no Orca. Contrato comum em AGENTS.md e importação em CLAUDE.md. Superpowers, Ponytail, Caveman, RTK e Context7 existentes são reutilizados. A permissão de Context7 é específica do projeto e autoriza apenas resolver bibliotecas e consultar documentação pública. Nesta máquina, `.claude/settings.local.json` repete essas duas permissões para sessões -p sem workspace trust persistido; o arquivo é excluído do Git. A configuração versionada permanece em `.claude/settings.json`.

```powershell
python -m unittest discover -s tests -v
python scripts/knowledge.py sync
python scripts/knowledge.py recall contract
git diff --check
git status --short
```

Agora existem pnpm lint, pnpm typecheck, pnpm test e pnpm verify para o núcleo offline. Não há build de aplicação. Python/Graphify continuam sendo ferramentas da infraestrutura. Versões e decisões em docs/adr/0001-offline-foundation.md.

## Execução resiliente obrigatória para comandos demorados

```powershell
python scripts/task_runner.py start --timeout 300 -- python tests/fixtures/command.py
python scripts/task_runner.py status <id>
python scripts/task_runner.py cancel <id>
```

`start` retorna imediatamente. Supervisor independente aplica prazo; o shell/agente não precisa manter uma chamada bloqueada. Job Object Windows (macOS: grupo de processos próprio, SIGTERM e depois SIGKILL) contém comando e descendentes. No macOS use `python3` no lugar de `python`. O log, timestamps, PID, bytes e exit code ficam em `.local/tasks/<id>/`. Consultar status e log em intervalos proporcionais; para trabalho longo, a cada 30 s. Comandos rápidos: 60 s; testes: 300 s; instalações/builds: 1.200 s ajustáveis.

Estados finais: SUCCEEDED, FAILED, TIMED_OUT, CANCELLED ou UNKNOWN. O status compara a criação do processo supervisor e seu PID. Se ele desaparecer, UNKNOWN informa que o resultado é desconhecido; o Job Object fecha a árvore. Cancelamento e timeout usam término forçado do Job Object: comandos devem ser retomáveis e artefatos devem ser inspecionados antes de repetir. Nunca repetir automaticamente migração, pagamento, deploy ou operação não idempotente.

Somente tarefas iniciadas pelo supervisor têm essa proteção. Não foi modificado o executor nativo do Orca, Claude ou Codex. Os três foram testados iniciando o supervisor local. Executar arquivos .cmd/.bat pelo interpretador nativo adequado; o runner recebe executáveis e argumentos literais, sem shell implícito. Para os CLIs npm, as provas usaram os executáveis nativos/Node reais, sem wrappers de shell.

BOOT-11 cobre comando curto, erro, progresso, silêncio saudável, timeout com filho, cancelamento, retomada e perda do supervisor. Se após dois minutos não houver saída em trabalho real, verificar estado e sinais do processo antes de decidir que travou. Logs e arquivos de pedido são privados à conta Windows, não um cofre: nunca incluir segredos ou dados pessoais em argumentos/saída.

## Conhecimento e memória

`python scripts/knowledge.py sync` atualiza hashes e o grafo local, sem consulta a LLM. `.local/knowledge/current.json` informa seu caminho. Consultar com `graphify query supervisor --budget 600 --graph <caminho>`. Memória explícita: `python scripts/knowledge.py recall contract`.

Cada namespace separa projeto/branch. Recall valida project_id, branch e hash da fonte. Se a fonte mudou, revisar se o fato continua verdadeiro e só então atualizar memória. Não habilitar captura de conversas, embeddings remotos ou memória agregada por conveniência. Claude-Mem e auto memory foram desativados no escopo Claude deste projeto; o plugin Claude-Mem Codex já estava desativado globalmente e foi preservado.

## Cota e transferência

O usuário autorizou handoff para Claude Opus com esforço medium se uma cota Codex ultrapassar 70%. Consultar apenas eventos token_count/rate_limits da sessão atual em marcos da tarefa. Não confundir tokens acumulados, ocupação de contexto e cotas primária/semanal. Sem daemon de monitoramento.

Ao ultrapassar: gerar resumo sanitizado do estado Git, arquivos, testes e pendências; iniciar `orca agent launch --agent claude --model opus --effort medium --prompt <resumo> --json` no checkout atual; confirmar recibo e handle e encerrar o agente original. Não substituir modelo nem duplicar lançamento após resposta ambígua.

## Rollback

Configurações locais criadas: `.claude/settings.json` e a sobreposição privada `.claude/settings.local.json`. Para revertê-la, conferir alterações posteriores e remover apenas as entradas desta entrega. Nenhuma configuração global foi alterada intencionalmente. Relatório anterior preservado em `.local/bootstrap-complete/before-final-docs/`; materiais administrativos em `C:/Users/Dourado/ai-dev-toolkit/projects/automacao_vagas/`.

Para reverter a infraestrutura, encerrar primeiro as tarefas que ela iniciou com `cancel <id>`, aguardar estado final e remover somente seus arquivos revisados. Não usar git clean/reset --hard, não apagar memória preexistente de outros projetos, não matar processos por nome. O terminal de prova Orca foi criado apenas para esta validação e pode ser fechado após seu término.
