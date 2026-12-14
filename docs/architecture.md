# Arquitetura — estado atual e direção do produto

Fonte: checkout e RFC-001 v2 fornecido pelo usuário em 03/12/2026. A autorização para começar no Windows e migrar ao Mac está registrada em [produto](product.md). Distinguir o núcleo offline implementado da direção futura do RFC.

## Infraestrutura existente

- AGENTS.md é o contrato comum; CLAUDE.md é sua ponte.
- scripts/task_runner.py supervisiona comandos por Windows Job Object ou, no macOS, por grupo de processos (killpg); ambos cobertos pela suíte de testes.
- scripts/knowledge.py e docs/knowledge/memory.json fornecem mapa estrutural e memória factual locais, com escopo e hashes. Não capturam conversas.
- tests/ cobre infraestrutura local. Python e Graphify pertencem às ferramentas, não ao runtime do produto.
- Logs e pedidos de comandos ficam em .local/, fora do Git e do índice. Não são cofre de segredos.

## Direção do RFC

TypeScript estrito, pnpm, schemas Zod, SQLite WAL com Drizzle/better-sqlite3 e fila durável. Worker, bot grammY e dashboard Next.js comunicam-se pelo banco. Operação final no Mac via launchd; segredos no Keychain. IA somente por adapters com saída validada. Gmail e formulários pertencem ao executor, sujeitos a aprovação do conteúdo exato.

## Núcleo offline implementado

- packages/contracts: RawJob, Evidence e os cinco estados iniciais, com Zod estrito nas fronteiras.
- packages/db: openDatabase aplica migrações versionadas sob bloqueio immediate e configura WAL, foreign_keys e busy_timeout. createApplication insere vaga, candidatura e evento inicial atomicamente; transition valida versão/transição e grava estado/evento na mesma transação.
- enqueue preserva a task original para dedupeKey repetida; claimTask adquire uma task elegível sob bloqueio immediate, incrementa attempts e permite retomada após expiração. Não implementa conclusão, retry/backoff ou execução de tarefas.
- Fatia e2e (ADR 0005, migração 0003): estados adicionais pending_approval, draft_failed, approved, discarded, snoozed, sending, sent e action_failed (grafo em transitions.ts, restrito à fatia); tabelas artifacts, approvals, actions e heartbeats; colunas applications.score/assessment. Helpers em packages/db/src/e2e.ts (aprovação atômica e idempotente, ação idempotente por chave, leituras da dashboard). packages/scoring/src/fit.ts: assessFit determinístico com pesos/corte em config/scoring.json; scripts/score_pending.ts pontua as `discovered`. A migração 0003 reconstrói applications/events com foreign_keys desligado durante migrações (verificado por foreign_key_check).
- Gatilhos preservam eventos contra UPDATE, DELETE e substituição por chave repetida. IDs são fornecidos pelo chamador; eventos usam applicationId:version.
- Datas UTC normalizadas para milissegundos; precisão excedente é rejeitada para não antecipar tarefas. O banco recebe um filename explícito e não grava caminhos da máquina.

[ADR 0001](adr/0001-offline-foundation.md) fixa as versões; [evidências](acceptance/offline-foundation.md) distinguem testes Windows de validações futuras. Não há apps ou integrações reais.

## Ajustes necessários antes dos módulos afetados

1. **Modelo:** a tabela resumida lista oito tabelas; o texto acrescenta heartbeats como nona. O DDL é parcial. Faltam relações explícitas entre candidatura, versões de artefatos e conjunto aprovado; não tratar o SQL ilustrativo como migração pronta.
2. **Estados:** a tabela omite saídas de draft_failed, action_failed, expired e responded, além de submitted_manually e detalhes de snoozed. Primeiro incremento implementa apenas discovered → filtered_out/scored e scored → below_threshold/drafting. As demais transições serão fechadas antes do respectivo módulo; estados desconhecidos são rejeitados.
3. **Envios:** UNIQUE na outbox evita duplicar registros locais, mas não garante um único envio remoto. Uma queda após o Gmail aceitar e antes do registro local deixa resultado ambíguo. Antes do executor, definir reconciliação; não reenviar automaticamente em caso ambíguo.
4. **Deduplicação:** remover senioridade da chave pode fundir vagas distintas. Antes da descoberta real, testar vagas de uma mesma empresa/cargo em níveis diferentes; preservar identidade da fonte e não fundir casos ambíguos silenciosamente.
5. **Aprovação:** definir serialização canônica do conjunto de artefatos e vínculo com destino e ação, além de expiração, nonce e invalidação. Redirecionamento para endereço de teste precisa fazer parte do conteúdo revisado. Dry-run de e-mail ainda tem efeito externo.
6. **Eventos:** a transação grava estado e evento no SQLite. SSE é uma visão posterior dos eventos persistidos, não publicação atômica na rede dentro da transação.
7. **Fidelidade:** referências a evidências e correspondência de métricas são verificações necessárias, mas não provam toda a semântica do texto. Manter evals e revisão humana; não prometer prova automática completa de veracidade.
8. **Operação:** FileVault, login, energia e launchd precisam de decisões próprias no Mac. Não aplicar automaticamente os comandos globais sugeridos pelo RFC. Alerta de máquina totalmente fora do ar não pode depender só do processo que parou.

## Portabilidade e persistência

Separar diretório do checkout e raiz privada de dados. Persistir caminhos relativos à raiz de dados e datas UTC; horários do scheduler usam America/Sao_Paulo. Segredos não entram no Git, no banco ou em argumentos de processos.

No Windows, desenvolvimento offline com fixtures sintéticas. Integrações com Keychain e launchd só no Mac. Dependências nativas devem ser instaladas/recompiladas no destino: não copiar node_modules nem ambientes locais.

O clone transfere somente conteúdo commitado e publicado, operações ainda não solicitadas. SQLite, perfil, PDFs, backups, sessões de navegador e credenciais não acompanham o clone. Ver [migração](runbooks/macos-migration.md) e [plano do primeiro incremento](superpowers/plans/2026-12-03-offline-foundation.md).
