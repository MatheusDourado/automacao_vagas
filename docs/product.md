# Produto e escopo — ORCA CareerOps

Estado em 03/12/2026: `offline-core implemented / validation recorded separately`. Fonte: RFC fornecido pelo usuário e autorização nesta sessão: “Pode começar por aqui mesmo depois eu migro”. O bootstrap anterior continua sendo evidência histórica das ferramentas Windows, não aceite do produto.

## Direção adotada

Pipeline pessoal que descobre vagas, avalia aderência, prepara material baseado em evidências e exige aprovação humana para candidaturas. Desenvolvimento inicial neste notebook Windows; execução contínua e persistência definitivas no Mac, inicialmente descrito pelo RFC como Mac Mini M4.

O [RFC-001 v2](RFC-001-v2.md) foi importado sem alterações. Seu cabeçalho “Proposta para aprovação” foi preservado: a autorização permite começar aqui e preparar a fundação do produto, sem presumir aprovação de todas as decisões futuras, uso de contas ou operação real.

## Primeiro incremento

Preparar contratos de dados, banco SQLite e máquina de estados, com fixtures sintéticas e testes offline. TypeScript estrito e workspace pnpm são a direção do RFC. Dependências locais foram autorizadas e instaladas. A decisão de versões está no [ADR 0001](adr/0001-offline-foundation.md); execução e limites constam nas [evidências](acceptance/offline-foundation.md).

Aceite do primeiro incremento (Windows; Mac pendente):

- Entradas de vaga e evidência validadas; nenhum perfil pessoal necessário.
- Transições permitidas e rejeitadas testadas; mudança de estado e evento na mesma transação, com controle de versão.
- Fila durável com lease, retomada e deduplicação testadas em SQLite temporário.
- Nenhum acesso a Telegram, Gmail, fontes reais ou provedores de IA; nenhum efeito externo.
- Caminhos de dados configuráveis e relativos à raiz de dados; nenhum caminho do notebook persistido no banco.
- Verificações executadas no Windows; compatibilidade no Mac permanece pendente até prova real.

## Adoção documental anterior (histórico)

RFC preservado; contrato e fontes de produto reconciliados; arquitetura proposta separada da infraestrutura existente; plano do primeiro incremento e orientação de migração escritos; conhecimento sincronizado. Não cria scaffold, banco, dependências ou serviços de produto.

## Limites mantidos

Sem scraping autenticado, contorno de CAPTCHA/2FA, submissão automática sem confirmação, fatos inventados no CV, nuvem ou dashboard exposto na rede. Instalação local autorizada somente para o primeiro incremento; sem instalação global ou deploy; commit, push e PR somente sob pedido, pelo fluxo de [entrega](runbooks/delivery.md). Integrações e gastos não estão autorizados por compartilhar o RFC.

## Decisões do usuário — 03/12/2026

- Conectores e fontes de busca ficam sob responsabilidade da automação, respeitando os limites acima (sem scraping autenticado, fontes com termos checados).
- Modalidade: remoto como prioridade; híbrido e presencial aceitos apenas nas localidades definidas no perfil privado; pisos por tipo de contrato, modalidade e senioridade ficam em `profile/`.
- Piso salarial, conta de e-mail da automação e localidade ficam em `profile/preferences.json`, fora do Git (repositório público). A conta de e-mail já está autenticada no Orca.
- Perfil mestre (`profile/master_profile.json`) em JSON, não YAML como no RFC 6.5 (sem dependência nova); `preferences` permanece separado em `profile/preferences.json`. Exemplo sintético em `config/master_profile.example.json`.
- Telegram: bot ainda será cadastrado pelo usuário.

## Decisões ainda abertas

- Execução e compatibilidade no Mac: versões locais fixadas pelo ADR 0001, destino ainda não testado.
- Detalhamento das seis fases: o arquivo contém apenas um marcador de conteúdo incorporado para o roadmap. O plano local cobre só o primeiro incremento, sem inventar o cronograma ausente.
- Empresas-alvo específicas (opcionais: a própria automação escolhe conectores e fontes) e idioma do perfil.
- Destino de teste do dry-run, bot do Telegram (usuário ainda vai cadastrar) e termos de uso recorrente dos CLIs de IA.
- Semântica de confirmação/reconciliação de envio após falha ambígua e detalhes do fluxo de confirmação de formulário.
- Configuração operacional do Mac, armazenamento privado e backup; nenhuma mudança no sistema será automática.

Os CA-01 a CA-10 continuam sendo metas do produto. Nenhum foi validado nesta etapa documental.
