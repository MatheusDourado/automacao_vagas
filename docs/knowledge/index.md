# Índice de conhecimento

Backend: `local-document-map-v2` + memória factual versionada + grafo estrutural Graphify 0.9.124. Sem LLM, embeddings, captura de conversas, serviço residente ou upload de código.

Escopo: projeto `orca:7946ba62-e06c-4d3d-adf8-3f22a40759c8`, ambiente local. A memória factual é compartilhada por projeto (qualquer branch ou sessão nova); só o grafo local é por branch. Fontes canônicas prevalecem sobre os índices. Data de adoção: 03/12/2026; confiança: verified para os fatos testados.

| Tema | Fonte |
|---|---|
| Política compartilhada | [AGENTS.md](../../AGENTS.md) |
| Escopo e requisitos pendentes | [Produto](../product.md) |
| Componentes e fronteiras | [Arquitetura](../architecture.md) |
| Padrões | [Engenharia](../engineering-standards.md) |
| Entrega GitHub dev/homol/prod e gates | [Entrega](../runbooks/delivery.md) |
| Comandos, segurança e rollback | [Operação](../runbooks/development.md) |
| Evidências e gates | [Bootstrap](../bootstrap-report.md) |
| Proveniência e auditoria | [Sync-log](sync-log.md) |

## Produto — adoção de 03/12/2026

O estado foundation-only do bootstrap é histórico. A autorização posterior permite iniciar a preparação do ORCA CareerOps no Windows, com destino no Mac. Escopo corrente em docs/product.md. O núcleo offline foi implementado posteriormente com dependências locais autorizadas; worker, bot, dashboard e integrações permanecem futuros.

| Tema | Fonte |
|---|---|
| RFC original preservado | [RFC-001 v2](../RFC-001-v2.md) |
| Primeiro incremento offline | [Plano](../superpowers/plans/2026-12-03-offline-foundation.md) |
| Continuidade no Mac | [Migração](../runbooks/macos-migration.md) |
| Stack do núcleo offline | [ADR 0001](../adr/0001-offline-foundation.md) |
| Filtros eliminatórios (scoring) | [ADR 0003](../adr/0003-scoring-filters.md) |
| Conectores de descoberta (Greenhouse, Lever, Ashby; agregadores Himalayas, Remote OK, Working Nomads e feeds RSS ProgramaThor e We Work Remotely em Fontes) | [ADR 0002](../adr/0002-discovery-connectors.md) |
| Ingestão e filtros (ingest) | [ADR 0004](../adr/0004-ingest-pipeline.md) |
| Fontes de vagas ativas e termos | [Fontes](../sources.md) |
| Verificações do incremento | [Evidências](../acceptance/offline-foundation.md) |

## Consultas reais

```powershell
python scripts/knowledge.py recall contract
python scripts/knowledge.py sync
```

O sync escreve `source-manifest.json` com hashes das fontes permitidas e `.local/knowledge/current.json` com o caminho do grafo da branch atual. Usar esse caminho:

```powershell
graphify query supervisor --budget 600 --graph <caminho-do-graph.json>
```

Começar pelo mapa e por uma consulta limitada, depois ler arquivos e trechos exatos. Não tratar resultados antigos como verdade: recall rejeita fonte com hash alterado (frescor por hash, não por branch) e memória de outro projeto. Mudanças aceitas exigem verificar o fato antes de atualizar seu hash; nunca apenas recalcular hashes para ocultar uma decisão obsoleta.

## KNOW-01

Ao concluir demanda: capturar `git diff <base>`, staged quando pertinente e `git ls-files --others --exclude-standard`; classificar renomes/deleções e executar `python scripts/knowledge.py sync` uma vez depois das verificações. O Graphify reutiliza extração incremental; staging remove referências a arquivos removidos. Reconciliar fatos aceitos e registrar resultado aqui no sync-log. Validar recuperação cruzada quando contrato/backend mudarem.

Allowlist: contratos raiz, `.gitignore`, documentação Markdown em docs, JSON específico de identidade/memória, Python em scripts e tests. Excluídos: configurações de clientes, `.env`, logs, .local, dependências, arquivos fora da allowlist, symlinks/junctions e fontes privadas. O manifesto não inclui a si próprio nem o log de auditoria, evitando autorreferência.

A sincronização é um comando executável do gate de entrega, orientado pelo contrato; não foi criado daemon ou agendamento oculto. Claude-Mem automático não é usado: sua captura ampla não é necessária para esta memória factual isolada.
