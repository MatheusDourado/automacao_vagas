# Continuidade do Windows para o Mac

Estado em 03/12/2026: orientação para futura migração, ainda não executada. O desenvolvimento começa no notebook; o Mac será o destino de execução e persistência do produto.

## Código

O repositório está com arquivos novos não commitados. Clonar no Mac agora não recupera esses arquivos. Antes da troca, revisar o inventário e obter a autorização correspondente para commit/push; alternativamente, transferir uma cópia local revisada por meio escolhido pelo usuário. Não incluir .local, credenciais, logs ou configuração privada dos clientes.

No destino, ler AGENTS.md, docs/knowledge/index.md e o plano em andamento. Verificar branch e conteúdo recebido. As dependências locais deste incremento foram autorizadas; usar Node >=24.18.0 <25, pnpm 12.8.1 e pnpm install --frozen-lockfile --state-dir .local/pnpm-state. Instalações globais continuam fora da autorização. node_modules e binários nativos são recriados no Mac, não copiados do Windows.

## Dados

Existe código SQLite, mas os bancos criados pelos testes são temporários e removidos; não existe banco pessoal ou perfil do produto a migrar. Quando existirem, manter fora do Git: SQLite, master_profile, artefatos, backups e sessões de navegador. A raiz de dados deve ser configurável; não gravar caminhos absolutos do Windows nos registros.

Antes de transferir estado real, pausar worker, bot e executor na origem e impedir operação concorrente no destino. Usar backup consistente pela API de backup do SQLite ou ferramenta equivalente, com verificação de integridade; não copiar somente o arquivo principal de um banco aberto em WAL. Transferir artefatos referenciados, conferir hashes e testar restauração antes de ativar processos. Manter a origem preservada até confirmar a restauração.

## Segredos e clientes

Configurar Keychain e autorizações OAuth/Telegram no Mac, sem exportar segredos para arquivos do repositório. Sessões autenticadas não são material de bootstrap. Nenhuma captura de conversas ou serviço externo de memória será habilitado.

Memória factual em docs/knowledge é versionável. O staging, o grafo e current.json em .local são locais à máquina: regenerar no Mac depois de validar as ferramentas e compatibilidade. Não copiar ponteiros absolutos do Windows. O supervisor task_runner.py atual usa Windows Job Objects e não deve ser apresentado como funcional no Mac; sua alternativa precisa ser definida antes de comandos demorados no destino.

## Operação final

Só instalar LaunchAgents após validar o aplicativo no Mac e autorizar a instalação. Manter dashboard em 127.0.0.1 e dry-run por padrão. Dry-run com e-mail de teste ainda envia mensagem real e requer autorização. Ajustes de energia, login e FileVault são decisões do usuário; não executar comandos globais automaticamente.

Aceite da migração: código recebido, dependências reproduzíveis, restauração íntegra, segredos locais configurados sem vazamento, testes do incremento passando no Mac e apenas uma instância operacional ativa. Testes de 72 h e CA-01 a CA-10 pertencem às fases posteriores.
