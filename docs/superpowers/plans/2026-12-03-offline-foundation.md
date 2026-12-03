# Fundação offline — plano de implementação

> Para execução por agentes: usar superpowers:executing-plans, em tarefas sequenciais neste checkout. Execução local autorizada pelo usuário, com dependências locais e uma revisão independente exigida pelo fluxo de execução. Sem instalação global ou commit automático.

**Objetivo:** validar contratos, transições e fila SQLite com dados sintéticos no Windows, preparando continuidade no Mac.

**Arquitetura:** workspace TypeScript mínimo com packages/contracts e packages/db. SQLite é a fonte de estado e eventos; nenhuma aplicação ou integração externa é necessária para provar o primeiro incremento.

**Stack do plano original (versões efetivas no ADR 0001):** TypeScript estrito/ESM, pnpm, Zod, Vitest, SQLite via better-sqlite3 e Drizzle. Versões serão fixadas após consultar documentação oficial e conferir runtimes existentes, sem instalação global. A versão Node 22 do RFC precisa de validação de suporte antes da adoção.

**Spec:** [produto](../../product.md), [arquitetura](../../architecture.md) e [RFC original](../../RFC-001-v2.md). Este plano cobre um recorte, não todas as seis fases.

## Restrições globais

- Windows é o ambiente inicial; macOS é o destino. Não usar launchd ou Keychain no código do núcleo offline.
- Sem dados pessoais, credenciais, chamadas HTTP/LLM ou mensagens reais.
- Caminhos relativos à raiz privada de dados; datas UTC.
- Não alterar scripts/task_runner.py para simular portabilidade.
- Não criar apps ou pacotes sem consumidor neste incremento.
- Não declarar scripts pnpm funcionais até executá-los. Instalação local do incremento foi explicitamente autorizada; outras instalações exigem autorização correspondente.

## Foco da revisão

1. Entrada vazia, inválida ou com campos inesperados: rejeitar sem gravar dados parciais (tarefa 1).
2. Banco fechado/reaberto: estado e fila sobrevivem; dados continuam isolados em diretório temporário (tarefa 2).
3. Dois consumidores: somente um adquire o mesmo lease ativo (tarefa 2).
4. Dois autores sobre a mesma versão: o segundo recebe conflito e não grava evento (tarefa 2).
5. Falha entre atualização e evento: rollback mantém ambos consistentes (tarefa 2).

## Tarefa 1 — contratos mínimos executáveis

**Arquivos:** package.json, pnpm-workspace.yaml, pnpm-lock.yaml, tsconfig.json, biome.json; packages/contracts/package.json, src/index.ts, src/job.ts, src/evidence.ts, src/application.ts e tests/contracts.test.ts. Caminhos src/tests relativos ao pacote.

**Interfaces:** schemas estritos exportam RawJob (sourceId, externalId, company, title, url, description), Evidence (id, text) e ApplicationStatus. Campos de RawJob/Evidence são strings não vazias; url deve ser HTTP(S). Estados iniciais: discovered, filtered_out, scored, below_threshold e drafting. Não implementar o perfil completo nem contratos de IA antecipadamente.

- [x] Conferir runtimes locais e documentação oficial; registrar versões suportadas. Se faltar instalação autorizada, registrar bloqueio específico antes de executar instaladores.
- [x] Criar workspace mínimo e testes para objeto válido, título vazio, URL inválida e campos inesperados. Verificar falha pela ausência dos schemas, sem mascarar erro de ferramenta.
- [x] Implementar os schemas Zod e exportações, com tipos inferidos.
- [x] Executar testes, typecheck e lint pelo supervisor. Criar pnpm verify somente com comandos que existam e tenham passado; registrar resultados.

## Tarefa 2 — estado e fila persistentes

**Arquivos:** packages/db/package.json, src/index.ts, src/database.ts, src/schema.ts, src/transitions.ts, src/tasks.ts, migrations/0001_offline.sql e tests/database.test.ts. Caminhos src/migrations/tests relativos ao pacote.

**Consome:** RawJob e ApplicationStatus da tarefa 1. **Produz:** openDatabase(filename: string), transition(db, { applicationId, expectedVersion, to, actor, at }), enqueue(db, { id, type, payload, dedupeKey, runAfter }) e claimTask(db, { now, leaseUntil }). Datas são strings ISO UTC e claimTask retorna task ou null. Retornos de transition distinguem sucesso, conflito de versão e transição inválida. Fila neste recorte aceita somente tipo assess_fit; payload contém jobId.

- [x] Escrever testes de persistência após reabertura, conflito de versão, transição inválida, rollback de evento, dedupeKey repetida, lease ativo e lease expirado com duas conexões.
- [x] Confirmar que os testes falham pela implementação ausente.
- [x] Implementar migração de jobs, applications, events e tasks; WAL, foreign_keys e busy_timeout=5000 em cada conexão. A configuração privada usa arquivo temporário nos testes.
- [x] Implementar discovered → filtered_out/scored e scored → below_threshold/drafting, versionamento otimista e evento na mesma transação. Não admitir destinos adicionais antes de especificá-los.
- [x] Implementar enqueue idempotente e claim atômico com lease; rejeitar leaseUntil menor ou igual a now. Deduplicação mantém a task original; lease expirado permite retomada sem duplicar a task.
- [x] Executar verify pelo supervisor e revisar diff. Não testar envio remoto: o executor não pertence a esta etapa.

## Encerramento do incremento

- [x] Atualizar comandos reais, versões e resultados em docs/runbooks/development.md e docs/architecture.md.
- [x] Executar os testes locais de infraestrutura conforme AGENTS.md, sem repetir provas extensas de bootstrap.
- [x] Capturar delta incluindo novos arquivos; revisar exclusões e ausência de dados pessoais; reconciliar memória e executar knowledge.py sync pelo supervisor.
- [x] Registrar Windows verificado e Mac pendente. Nenhum CA de operação real pode ser declarado aprovado por estes testes offline.

Plano executado no Windows. Evidências em docs/acceptance/offline-foundation.md; ajustes e versões no ADR 0001. Task 2 ganhou createApplication, inputs.ts, journal de migração e testes com worker threads. SQL versionado é aplicado usando readMigrationFiles do Drizzle sob transação SQLite immediate. Não contém instruções de commit/push; essas operações continuam reservadas a pedido do usuário.
