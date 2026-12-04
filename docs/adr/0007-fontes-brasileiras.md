# ADR 0007 — fontes só de empresas brasileiras

Data: 03/12/2026. Status: adotado (MVP).

## Decisão

- `config/sources.json` ganha `companyCountry` (ISO alfa-2 ou `mixed`) e `enabled`, ambos obrigatórios em `validateSources`.
- `config/discovery.json` com `onlyBrazil: true` (arquivo à parte para não quebrar o formato de array). `selectSources` mantém só `enabled` e, com `onlyBrazil`, só `companyCountry === "BR"`; `mixed` nunca roda nesse modo.
- Multinacionais (GitLab, Docker, Sentry etc., Clara/Kavak como MX) e agregadores globais (Himalayas, Remote OK, Working Nomads, WWR) ficam `enabled: false`.
- Novas fontes BR: boards GitHub (frontendbr, backend-br, react-brasil), Inter, Wildlife Studios, RD Station, Neon. Outras empresas sondadas (PicPay, Creditas, Loft, CloudWalk, Hotmart, Olist, Cora, iFood, ContaAzul etc.) não têm board público nos três ATS suportados.
- Gupy: `portal.api.gupy.io` respondeu 404 nos endpoints de vagas; o portal de busca virou conector no adendo abaixo.
- `junior` entra em `jobFactsSchema` só por label explícito e é sempre rejeitado pelos filtros.

## Limites

Os filtros não eliminam por cargo: vagas não técnicas e títulos com "Júnior" sem label passam. País da empresa é julgamento manual (Wildlife Studios: fundada em São Paulo, sede jurídica nos EUA). Termos de serviço não revisados.

## Adendo (03/12/2026): portais BR sem API oficial

Entram `gupy` (portal de busca, um termo por fonte, só a 1ª página: `offset` é ignorado), `coodesh` (sitemap + JSON-LD, máx. 40 páginas, lastmod de 30 dias) e `trampos` (API interna v2, só vagas tech). Todos `companyCountry: "BR"`. Lemos páginas/endpoints públicos não documentados, sem login; podem mudar sem aviso e o conector falha com erro claro, contado em `errors`. User-Agent `careerops-personal/0.1`, 1 s entre requisições. Termos de uso e robots.txt NÃO revisados. `validateSources` aceita termos com espaço no board do `gupy`; `run_once.ts --only a,b` restringe os conectores.
## Adendo: alertas por e-mail (tier 3)

Conector `email-alerts` com uma fonte por plataforma (linkedin, indeed, glassdoor, catho, infojobs, vagascom, gupy) e campo `senders` obrigatório nessas entradas. Lê o Mail.app via osascript (script fixo por stdin; dias e remetentes por argv), filtrando no Mail por remetente e data; usa o `source` MIME porque o `content` do Mail descarta URLs. Plataformas globais ficam `mixed` e passam em `selectSources` sob `onlyBrazil` porque cada vaga é filtrada por `isBrazilLocation` (vaga sem local é descartada). Parsers são ancorados na URL canônica da vaga (hash estável como `externalId`) e tomam as linhas anteriores como título, empresa e local. Limites: só o formato do LinkedIn foi validado com e-mails reais (contagens, sem conteúdo); os demais seguem formatos públicos conhecidos e podem exigir ajuste; teto de 200 mensagens por leitura.
