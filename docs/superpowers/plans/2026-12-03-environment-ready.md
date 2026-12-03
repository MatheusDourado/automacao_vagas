# Ambiente pronto — plano de execução

Objetivo autorizado: concluir e validar a preparação do ambiente para iniciar desenvolvimento, sem implementar o produto nem escolher sua stack.

Contrato: AI Development Toolkit v2.2 fornecido pelo usuário. Implementação inline com verificações locais e revisão final independente. Sem commit/push/deploy. Preservar configurações e arquivos locais.

- [x] Shell: testes primeiro; supervisor local separado do shell, Job Object Windows para conter descendentes, prazo externo, logs, status e cancelamento. Testar sucesso, erro, progresso, silêncio, travamento com filho, cancelamento e retomada. Integrar o comando nos dois clientes e no Orca.
- [x] Conhecimento: atualização reproduzível de fontes permitidas, memória local com proveniência e isolamento por projeto/branch; Graphify determinístico, sem LLM ou upload. Provar consultas e invalidação após mudança em fixture.
- [x] Clientes: validar descoberta e leitura de Superpowers/Ponytail/Caveman e chamada real Context7; recuperar o mesmo fato e grafo nos dois clientes. Não ativar captura automática de conversas.
- [x] Entrega: repetir gates e idempotência, revisar código, reconciliar hashes, atualizar relatório e prontidão do ambiente. Decisões do produto permanecem na próxima demanda e não impedem prontidão das ferramentas.

Riscos a verificar: processos filhos órfãos; PID reutilizado; comandos iniciados fora do supervisor; índice lendo segredos/symlinks ou projeto vizinho; alterações globais involuntárias; plugins apenas declarados sem chamada real. Componentes opcionais sem uso ficam explicitamente desativados, não são instalados por catálogo.
