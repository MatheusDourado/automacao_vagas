# automacao_vagas — ORCA CareerOps

Desenvolvimento inicial no Windows; execução e persistência definitivas no Mac. O usuário forneceu o RFC-001 v2 e autorizou começar neste notebook em 03/12/2026.

**Estado:** núcleo offline implementado em packages/contracts e packages/db: contratos validados, SQLite, estados/eventos atômicos e aquisição de tarefas com lease. Ainda não há worker, bot, dashboard ou integração externa. O READY do bootstrap refere-se às ferramentas Windows; o Mac continua pendente de execução real.

- [Contrato comum](AGENTS.md) e [ponte Claude](CLAUDE.md).
- [RFC original](docs/RFC-001-v2.md), [escopo adotado](docs/product.md) e [arquitetura e ressalvas](docs/architecture.md).
- [Plano do primeiro incremento](docs/superpowers/plans/2026-12-03-offline-foundation.md), [decisão de stack](docs/adr/0001-offline-foundation.md) e [evidências](docs/acceptance/offline-foundation.md).
- [Continuidade no Mac](docs/runbooks/macos-migration.md).
- [Bootstrap histórico](docs/bootstrap-report.md), [operação](docs/runbooks/development.md) e [conhecimento](docs/knowledge/index.md).

## Produto offline

Requer Node >=24.18.0 <25 e pnpm 12.8.1. Dependências diretas e versões estão no package.json; detalhes em docs/adr/0001-offline-foundation.md.

```powershell
pnpm install --frozen-lockfile --state-dir .local/pnpm-state
pnpm verify
```

No Windows deste projeto, comandos demorados devem passar pelo supervisor. Para evitar wrappers .cmd/.ps1, usar o executável pnpm instalado:

```powershell
python scripts/task_runner.py start --timeout 300 -- C:/Users/Dourado/AppData/Roaming/npm/node_modules/pnpm/pnpm.exe verify
```

O caminho acima é uma instrução desta máquina, não configuração do aplicativo. Testes usam SQLite temporário e dados sintéticos; não existe estado pessoal de produto a transferir.

## Comandos da infraestrutura

```powershell
python scripts/knowledge.py recall contract
python scripts/task_runner.py start --timeout 300 -- python -m unittest discover -s tests -v
python scripts/task_runner.py start --timeout 300 -- python scripts/knowledge.py sync
```

Consultar `python scripts/task_runner.py status <id>`; cancelar com `python scripts/task_runner.py cancel <id>`. O supervisor atual é específico do Windows. Agora existem pnpm test, pnpm typecheck, pnpm lint e pnpm verify; outros comandos do RFC continuam futuros.

Nenhum commit ou push foi feito nesta etapa. Arquivos ainda não commitados não estarão disponíveis ao clonar no Mac.
