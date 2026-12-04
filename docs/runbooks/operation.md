# Operação (Mac mini) — fatia ponta a ponta

Contrato: [ADR 0005](../adr/0005-e2e-mvp.md). Tudo roda em **dry-run**: nenhum e-mail chega a uma empresa.

## Segredos (Keychain, conta `careerops`)

Nunca em `.env`, argv ou log.

```sh
security add-generic-password -U -s careerops.telegram.bot_token -a careerops -w   # pede o valor no prompt
node scripts/telegram_setup.ts            # com o bot criado no @BotFather: envie /start ao bot e rode; mostra chatId
node scripts/telegram_setup.ts --save <chatId>   # grava careerops.telegram.chat_id
```

`careerops.hmac_key` (32 bytes hex) é criada sozinha no primeiro uso, via `security -i` (stdin).

## `.env`

`cp .env.example .env` (ignorado pelo git; carregado com `process.loadEnvFile`).

| Variável | Efeito |
| --- | --- |
| `ORCA_DRY_RUN` | `1` por padrão. Qualquer valor diferente de exatamente `0` é dry-run. `0` faz o executor lançar "produção não autorizada". |
| `ORCA_TEST_EMAIL` | Único destinatário em dry-run. Sem ela a ação falha sem enviar. |
| `ORCA_DATA_ROOT` | Raiz de dados (padrão `.local/data`): `careerops.sqlite` e `artifacts/<candidatura>/v<n>/`. |
| `ORCA_LLM_PROVIDER` | `codex` (padrão: `codex exec`, com Claude como fallback) ou `claude` (só `claude -p`). |
| `ORCA_CODEX_MODEL` | Modelo do `codex exec`. O `config.toml` pessoal é ignorado (plugins não ficam ao alcance de texto de vaga), então defina o modelo aqui. |
| `ORCA_LLM_MODEL` | Modelo do `claude -p` (padrão `sonnet`). |

## Geração de CV/e-mail (Codex → Claude)

`scripts/lib/llm.ts` é a fábrica única (pipeline, bot, `draft_one`). Codex roda em sandbox `read-only`, cwd temporário vazio, prompt por stdin, resposta lida de `--output-last-message`, timeout de 180 s. Qualquer falha do Codex (spawn, saída não zero, timeout, resposta vazia, JSON/schema inválido após o único retry do `runJson`) refaz o pedido uma vez no Claude (com o retry dele). Pior caso: 2 chamadas por provedor. O provedor efetivo fica em `generator` dos artefatos e em `cv.json`, e o cartão do Telegram mostra "🤖 gerado por Codex" ou "Claude (fallback)". O Codex precisa estar logado (`codex login`) no usuário que roda o serviço.

## Executar

```sh
node scripts/pipeline.ts [--db <sqlite>] [--limit N] [--no-ingest]   # ingere, pontua, redige N, notifica, executa
node scripts/bot.ts                                                   # long polling (processo contínuo)
```

O pipeline não faz polling: só envia as aprovações pendentes. Sem token/chat no Keychain imprime
`telegram não configurado` e segue. O bot responde `/status` (funil) e aceita Aprovar, Ajustar, Depois e Descartar.
Ajustar: a próxima mensagem de texto vira nota de revisão (evento `drafting`); o ciclo seguinte redige de novo.
A nota ainda não é enviada ao LLM.

## Alertas de vaga por e-mail

Conector `email-alerts` (tier 3, ADR 0007): lê no Mail.app (conta "Google", Gmail) os alertas de vaga que você assina nas plataformas, sem scraping. Só entram mensagens dos remetentes listados em `config/sources.json` (`senders`) dos últimos 3 dias; nenhuma outra mensagem tem o corpo lido, e corpos nunca são gravados em log.

Como assinar (use o Gmail já configurado no Mail.app; frequência diária):

- LinkedIn: Vagas, busque "Desenvolvedor Full Stack" (e depois "React Native"), local Brasil, ative "Receber alertas" e escolha e-mail diário.
- Indeed: busque o cargo com local "Brasil" ou "Remoto" e clique em "Receber vagas por e-mail".
- Glassdoor: busque o cargo, filtre Brasil e ative "Criar alerta de vagas".
- Catho: Minha conta, Alertas de vagas, crie um alerta por cargo e cidade/remoto.
- InfoJobs: busque a vaga e use "Criar alerta" (receber por e-mail).
- Vagas.com: busque a vaga e use "Criar alerta de vagas".
- Gupy: no portal de candidatos (portal.gupy.io), salve a busca e ative o alerta por e-mail.

Requisitos: Mail.app aberto e sincronizando a conta; na primeira execução, conceder em Ajustes do Sistema, Privacidade e Segurança, Automação, permissão do terminal/Node para controlar o Mail. Sem permissão ou sem o Mail, a fonte acusa erro (contado em `errors`) e as demais seguem. Mensagem de remetente conhecido em formato não reconhecido conta em `rejected`. Com `onlyBrazil`, cada vaga só passa se o local indicar Brasil (UF, cidade conhecida ou "Brasil"); vaga sem local é descartada. Cada plataforma é uma fonte (`email-alerts/<plataforma>`); os padrões de remetente podem ser ajustados no JSON.

## Envio pelo Gmail (SMTP)

Com a tela bloqueada o Mail.app não é confiável; o envio padrão é SMTP do Gmail pelo `curl` do macOS (sem dependências). Sem as credenciais abaixo, bot e pipeline avisam e voltam ao Mail.app.

1. Ative a verificação em duas etapas na conta Google.
2. Crie uma senha de app em https://myaccount.google.com/apppasswords.
3. Coloque `GMAIL_APP_PASSWORD=` (e `GMAIL_USER=`, padrão `ORCA_TEST_EMAIL`) no `.env`.
4. Rode `node scripts/gmail_setup.ts`: grava `careerops.gmail_user` e `careerops.gmail_app_password` no Keychain, remove as duas linhas do `.env` e imprime "credenciais Gmail OK" (ou o erro sem segredos).

A senha viaja só pelo stdin do `curl`. O `external_id` da ação passa a ser `smtp:<Message-ID>`. Para revogar, apague a senha de app na página acima e o item do Keychain.

## Assistente de candidatura (dry-run)

Veja ADR 0008. Login único: `node scripts/browser_login.ts` (abre o Chromium com janela em `.local/browser-profile`; entre no Gupy e no ProgramaThor e feche a janela; não rode com o bot executando o assistente). Teste manual sem login: `node scripts/assist_url.ts <url> --generic` (adicione `--headed` para ver). Depois de cada envio de teste o bot manda uma foto com o estado do formulário; o clique em Enviar é sempre seu, na plataforma; depois use "Já me candidatei". `ORCA_ASSIST_HEADED=1` abre o navegador no sweep. Chromium vem do cache do Playwright (playwright 1.60.0, build 1223); não rode `playwright install` sem necessidade.

## Garantias do dry-run

- Só o chat da allowlist (`careerops.telegram.chat_id`) é atendido; o resto é ignorado.
- O botão carrega HMAC(`ação|aprovação|nonce|artifact_set_hash`); o hash é recalculado dos arquivos em disco no clique e no envio.
- Aprovação vale 72 h, um clique decide, repetição não duplica a ação (`idempotency_key` = id da aprovação).
- Assunto igual ao da candidatura (sem prefixo); corpo termina com `Destino real: <url da vaga>; dry-run`; anexo `cv.pdf`; envio por Gmail SMTP (ou, como fallback, Mail.app via `osascript`, valores por argv; a primeira execução pede permissão de Automação).

## Serviços no Mac

- Dashboard e bot rodam como LaunchAgents `com.orca.careerops.dashboard` e `com.orca.careerops.bot`. Os plists ficam em `.local/launchd/` (caminhos absolutos da máquina, fora do Git); instalar com `cp .local/launchd/<label>.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/<label>.plist`; remover com `launchctl bootout gui/$(id -u)/<label>`. Logs em `.local/logs/`.
- A dashboard exige login (ADR 0006). Criar ou trocar a senha: `node scripts/dashboard_user.ts --user <nome>` (envia link, usuário e senha ao Telegram; `--password-stdin` define uma senha escolhida). Sem usuário no Keychain a dashboard recusa subir. Após 5 erros por IP em 15 min o login responde 429; reiniciar a dashboard zera o contador. Para encerrar todas as sessões, regravar `careerops.dashboard_key` e reiniciar a dashboard.
- A varredura é a automação "CareerOps varredura" do Orca (08/12/16/20h, America/Sao_Paulo), que executa `scripts/pipeline.ts --limit 3` em dry-run. Listar com `orca automations list`.
- O bot só deve ser instalado depois de `careerops.telegram.bot_token` e `careerops.telegram.chat_id` existirem no Keychain (`node scripts/telegram_setup.ts`).
- PWA: no Chrome do Android, abrir o endereço do túnel e usar "Instalar app". O app fica preso à URL; quando o túnel reinicia, o bot avisa o novo endereço no Telegram (lido de `.local/logs/tunnel.log`, no ciclo de 60 s) e o app deve ser reinstalado se parar de abrir. A sessão dura 30 dias.
- Pedido de candidatura pelo painel: botão "Preparar candidatura" na vaga (`scored`/`below_threshold`) leva a `drafting`; a varredura de 60 s do bot responde "Preparando candidatura", gera o rascunho e envia o cartão. Se travar, o claim expira em 15 min. "Já me candidatei" no cartão registra `submitted_manually`.

