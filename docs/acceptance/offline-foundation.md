# Evidências — primeiro incremento offline

Data: 03/12/2026. Ambiente: Windows, branch feat/offline-foundation, working tree sem commit. Este documento valida o núcleo offline; não declara prontidão operacional do produto ou do Mac.

## Resultados

| Verificação | Resultado | Tarefa do supervisor |
|---|---|---|
| pnpm verify: lint, TypeScript e testes | PASS; 40 testes em dois arquivos | 9a6900483d7b48f58e5f9cd92686adab |
| Infraestrutura Python | PASS; 10 testes | fa89263095324543814eea4792e8d448 |
| pnpm install --frozen-lockfile | PASS; lockfile aceito sem exceções de idade | 6f6882a701074a29ad53c126d7f8bcf6 |

Todos os processos acima encerraram SUCCEEDED/0. Logs locais em .local/tasks/<id>/output.log; não indexados nem publicados.

## Comportamentos comprovados

- RawJob/Evidence estritos rejeitam campos vazios, URLs inválidas, dados incompletos e campos inesperados.
- Banco persiste candidatura, evento e tarefa após fechar/reabrir; WAL, chaves estrangeiras e timeout configurados em cada conexão.
- Transições inválidas e conflitos de versão não gravam novo evento; falha na inserção de evento reverte a mudança de estado.
- Falha ao inserir candidatura reverte a vaga; entradas inválidas não deixam dados parciais.
- Histórico rejeita UPDATE, DELETE e INSERT OR REPLACE de evento existente.
- Dedupe preserva a tarefa original; lease ativo bloqueia nova aquisição; expiração permite retomada com attempts incrementado.
- Dois worker threads com conexões independentes e barreira de partida disputam a mesma tarefa: somente um a adquire.
- Quatro worker threads abrem um arquivo novo simultaneamente, com uma única migração aplicada.
- Datas de precisão acima de milissegundos são rejeitadas antes de persistir ou adquirir trabalho.

## Revisão e regressões

Revisão independente somente leitura encontrou três P2: histórico de migração consultado antes do lock, truncamento de frações de segundo e substituição de eventos burlando gatilho de DELETE. Todos foram tratados nesta entrega.

Os dois últimos foram reproduzidos por testes que falharam antes das correções (f070ab82154f45cfbcfc5c44ce69146b: 2 falhas, 21 testes de banco passando). A corrida de migração foi confirmada no código do migrador Drizzle instalado; o primeiro teste concorrente passou naquele escalonamento, portanto não se alega reprodução determinística anterior à correção. O leitor de migrações permanece o do Drizzle; decisão e execução agora ficam na mesma transação immediate.

Contratos: fase vermelha e verde observadas (e6633b82935e4e0cbeadaca7eeff7146 → 64db10fa317c48d5b7010da204d27c59). A API de banco teve falha inicial por módulo ausente antes de ser implementada. Não se apresenta erro de carregamento como teste funcional aprovado.

## Limites

Não há banco pessoal persistente: os testes usam diretórios temporários removidos ao terminar. Não há worker, conclusão/ack de tasks, retry/backoff, integração real, credencial ou perfil pessoal. As primitivas de lease não oferecem exatamente uma execução de efeitos externos.

Compatibilidade no Mac, launchd, Keychain, serviços de vagas, IA, Gmail, Telegram, PDFs e CA-01 a CA-10 permanecem pendentes dos incrementos correspondentes. Sem commit, push, PR ou deploy.

KNOW-01 e recuperação cruzada são registrados separadamente em docs/knowledge/sync-log.md. Percentuais históricos de cotas não foram usados como leitura atual; eventos token_count/rate_limits não estão expostos ao agente neste turno.
