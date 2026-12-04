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
| `ORCA_LLM_MODEL` | Modelo do `claude -p` (padrão `sonnet`). |

## Executar

```sh
node scripts/pipeline.ts [--db <sqlite>] [--limit N] [--no-ingest]   # ingere, pontua, redige N, notifica, executa
node scripts/bot.ts                                                   # long polling (processo contínuo)
```

O pipeline não faz polling: só envia as aprovações pendentes. Sem token/chat no Keychain imprime
`telegram não configurado` e segue. O bot responde `/status` (funil) e aceita Aprovar, Ajustar, Depois e Descartar.
Ajustar: a próxima mensagem de texto vira nota de revisão (evento `drafting`); o ciclo seguinte redige de novo.
A nota ainda não é enviada ao LLM.

## Garantias do dry-run

- Só o chat da allowlist (`careerops.telegram.chat_id`) é atendido; o resto é ignorado.
- O botão carrega HMAC(`ação|aprovação|nonce|artifact_set_hash`); o hash é recalculado dos arquivos em disco no clique e no envio.
- Aprovação vale 72 h, um clique decide, repetição não duplica a ação (`idempotency_key` = id da aprovação).
- Assunto `[TESTE CareerOps] …`; corpo termina com `Destino real: <url da vaga>; dry-run`; anexo `cv.pdf`; envio pelo Mail.app (`osascript`, valores por argv). A primeira execução pede permissão de Automação ao Mail.

## Serviços no Mac

- Dashboard e bot rodam como LaunchAgents `com.orca.careerops.dashboard` e `com.orca.careerops.bot`. Os plists ficam em `.local/launchd/` (caminhos absolutos da máquina, fora do Git); instalar com `cp .local/launchd/<label>.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/<label>.plist`; remover com `launchctl bootout gui/$(id -u)/<label>`. Logs em `.local/logs/`.
- A dashboard exige login (ADR 0006). Criar ou trocar a senha: `node scripts/dashboard_user.ts --user <nome>` (envia link, usuário e senha ao Telegram; `--password-stdin` define uma senha escolhida). Sem usuário no Keychain a dashboard recusa subir. Após 5 erros por IP em 15 min o login responde 429; reiniciar a dashboard zera o contador. Para encerrar todas as sessões, regravar `careerops.dashboard_key` e reiniciar a dashboard.
- A varredura é a automação "CareerOps varredura" do Orca (08/12/16/20h, America/Sao_Paulo), que executa `scripts/pipeline.ts --limit 3` em dry-run. Listar com `orca automations list`.
- O bot só deve ser instalado depois de `careerops.telegram.bot_token` e `careerops.telegram.chat_id` existirem no Keychain (`node scripts/telegram_setup.ts`).
- PWA: no Chrome do Android, abrir o endereço do túnel e usar "Instalar app". O app fica preso à URL; quando o túnel reinicia, o bot avisa o novo endereço no Telegram (lido de `.local/logs/tunnel.log`, no ciclo de 60 s) e o app deve ser reinstalado se parar de abrir. A sessão dura 30 dias.
