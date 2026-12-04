# ADR 0006 — Acesso remoto à dashboard

Data: 03/12/2026. Status: aceito (pedido do usuário para acompanhar pelo celular fora da rede local).

## Contexto

A RFC restringe a dashboard a `localhost`. O usuário precisa acompanhar pelo celular; a rede local não alcança o Mac pelo endereço de loopback, e o plano previa túnel HTTPS sujeito a ADR.

## Decisão

- Dashboard continua ligada a `127.0.0.1:4310`, somente leitura, sem servir arquivos.
- Túnel rápido do Cloudflare (`cloudflared tunnel --url`, binário já instalado, sem conta) como LaunchAgent `com.orca.careerops.tunnel`.
- Quando existe `careerops.dashboard_key` no Keychain, toda rota exige a chave: `?k=` uma vez, depois cookie `HttpOnly; Secure; SameSite=Lax` (Strict quebrava links abertos pelo Telegram) por 30 dias; comparação em tempo constante. O link com a chave é enviado apenas ao chat autorizado do Telegram.
- Nada de aprovação, envio, SQLite ou artefatos é exposto; aprovação continua no Telegram.

## Alternativas

ngrok com domínio estático e Cloudflare Tunnel nomeado dão endereço fixo, mas exigem conta e, no caso do Cloudflare, domínio. Tailscale exige app no celular. Ficam como evolução.

## Riscos e rollback

O endereço `trycloudflare.com` muda a cada reinício do túnel. O tráfego passa pelo Cloudflare; HTTPS não substitui a chave. Rotacionar a chave: regravar `careerops.dashboard_key` e reiniciar a dashboard. Rollback: `launchctl bootout gui/$(id -u)/com.orca.careerops.tunnel`.
