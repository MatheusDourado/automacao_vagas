# ADR 0006 — Acesso remoto à dashboard

Data: 03/12/2026. Status: aceito (pedido do usuário para acompanhar pelo celular fora da rede local).

## Contexto

A RFC restringe a dashboard a `localhost`. O usuário precisa acompanhar pelo celular; a rede local não alcança o Mac pelo endereço de loopback, e o plano previa túnel HTTPS sujeito a ADR.

## Decisão

- Dashboard continua ligada a `127.0.0.1:4310`, somente leitura nas consultas, sem servir arquivos. Há exatamente uma ação de escrita: pedir rascunho (`POST /api/applications/:id/prepare`, ver abaixo); aprovação e envio continuam exclusivos do Telegram.
- Túnel rápido do Cloudflare (`cloudflared tunnel --protocol http2 --url`; QUIC caía por timeout de rede, binário já instalado, sem conta) como LaunchAgent `com.orca.careerops.tunnel`.
- Acesso por login (usuário e senha), obrigatório: `scripts/dashboard.ts` não sobe sem `careerops.dashboard_user`, `careerops.dashboard_pass` e `careerops.dashboard_key` no Keychain. A senha é guardada como `scrypt$N$r$p$salt$hash` (N=2^15, r=8, p=1) e verificada em tempo constante. O login é `POST /login` (formulário, corpo até 4 KB, checagem de Origin/Referer contra o Host); o sucesso grava o cookie `cs=<exp>.<HMAC-SHA256(dashboard_key, usuário|exp)>` (`HttpOnly; Secure; SameSite=Lax`, 30 dias, sem estado no servidor, sobrevive a reinícios). `POST /logout` limpa o cookie. Sem sessão válida, HTML redireciona a `/login` e API/SSE respondem 401.
- Força bruta: 5 falhas por IP (`CF-Connecting-IP`, senão o endereço do socket) e 20 globais por 15 min, depois 429 com `Retry-After`; contadores em memória (zeram ao reiniciar).
- O usuário e a senha são criados por `scripts/dashboard_user.ts --user <nome>`, que gera a senha, grava o hash no Keychain e envia link, usuário e senha uma única vez ao chat autorizado do Telegram (nunca imprime a senha).
- O fluxo antigo `?k=<chave>` foi removido; links antigos caem em `/login`.
- CSP acrescida de `form-action 'self'` e `frame-ancestors 'none'`. POST só em `/login`, `/logout` e `/api/applications/:id/prepare`. Esta última exige sessão válida e a mesma checagem de Origin/Referer; só aceita `scored` ou `below_threshold` (409 caso contrário; `drafting` responde 200 idempotente) e move a candidatura para `drafting` (ator `painel`, detalhe "solicitado pelo painel") por uma conexão de leitura e escrita separada, aberta apenas nessa rota; todas as leituras seguem na conexão somente leitura. O bot (varredura de 60 s) avisa no Telegram, gera o rascunho e envia o cartão, para qualquer fonte.
- Nada de aprovação, envio, SQLite ou artefatos é exposto; aprovação continua no Telegram.

## Alternativas

ngrok com domínio estático e Cloudflare Tunnel nomeado dão endereço fixo, mas exigem conta e, no caso do Cloudflare, domínio. Tailscale exige app no celular. Ficam como evolução.

## Riscos e rollback

O endereço `trycloudflare.com` muda a cada reinício do túnel. O tráfego passa pelo Cloudflare; HTTPS não substitui o login. Rotacionar a senha: rodar `scripts/dashboard_user.ts` de novo. Invalidar todas as sessões: regravar `careerops.dashboard_key` e reiniciar a dashboard. A sessão é sem estado, então não há revogação individual antes dos 30 dias. Rollback: `launchctl bootout gui/$(id -u)/com.orca.careerops.tunnel`.

## Atualização: PWA (03/12/2026)

`/manifest.webmanifest`, `/sw.js`, `/offline.html` e `/icons/*.png` são públicos (sem dados pessoais; o navegador os busca sem cookie). O service worker só intercepta navegações (rede primeiro, `offline.html` como fallback) e nunca armazena API, SSE nem HTML autenticado. CSP ganhou `manifest-src 'self'`, `img-src 'self'`, `worker-src 'self'` e `script-src 'self'`. O app instalado fica preso à URL do túnel: o bot (`scripts/bot.ts`, varredura de 60 s) lê o último `*.trycloudflare.com` de `.local/logs/tunnel.log` e avisa no Telegram quando muda.
