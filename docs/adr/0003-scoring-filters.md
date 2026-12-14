# ADR 0003 — filtros eliminatórios determinísticos

Data: 03/12/2026. Status: adotado. Fonte: RFC-001 v2 (fluxo 3.1, passo 3: filtros sem LLM; vagas reprovadas vão para `filtered_out`).

## Decisão

`packages/scoring` expõe apenas `evaluateFilters(job, facts, preferences, now)`. O retorno é `{ status: "evaluated", pass, reasons[{code, detail}] }` com todas as regras reprovadas, ou `{ status: "invalid", issues }` quando a vaga ou os fatos não passam na validação. Entrada inválida não é rejeição: o chamador não deve movê-la para `filtered_out`. `now` inválido (NaN) lança `RangeError`. Sem LLM e sem score ponderado neste recorte.

- A vaga é validada por `rawJobSchema`. Os atributos extraídos (senioridade, modalidade, local, stack principal, salário máximo, data de publicação) formam o contrato compartilhado `jobFactsSchema`/`JobFacts` em `packages/contracts` (`src/job.ts`), todos opcionais.
- Senioridade segue o RFC, mais `junior` (só de label estruturado explícito, hoje no conector `github-issues`): `junior|pleno|senior|lead|staff|unknown`; `acceptedSeniorities` não inclui `junior`, então uma vaga `junior` elimina por `seniority_not_accepted`; `unknown` conta como ausente. `postedAt` é ISO 8601 com offset permitido.
- Preferências validadas por `preferencesSchema` (`maxAgeDays` inteiro positivo, padrão 30). Valores reais ficam no perfil privado, fora do git; testes usam valores sintéticos.
- Comparações de texto ignoram caixa, acentos e espaços repetidos. O local híbrido casa por contenção ("São Paulo, SP, Brazil" contém "Sao Paulo").
- Modalidade: remoto aceito (configurável); híbrido só em `hybridLocations` e presencial só em `onsiteLocations` (mesma contenção); presencial sem local conhecido é mantido.
- Piso salarial: tabela base PJ + pleno por modalidade (`pj.remote|hybrid|onsite`); senior/lead/staff = base × `seniorMultiplier`; CLT = piso PJ ÷ `cltDivisor`. `contractType` (`clt|pj|unknown`) é opcional nos fatos; conectores não o preenchem. Dimensão desconhecida usa o menor piso plausível: modalidade ausente = mínimo das três, contrato ausente/unknown = CLT, senioridade ausente/unknown = pleno. Os valores reais ficam só em `profile/`. Migração: o formato antigo (`salaryFloor.amount`) é recusado pelo schema estrito; o `profile/preferences.json` privado precisa ser reescrito na tabela `pj`.
- Idade: reprovada apenas se maior que `maxAgeDays`; exatamente 30 dias passa. Salário igual ao piso passa.
- Salário anual dividido por 12 é escolha deliberada e leniente: na dúvida não elimina. Pagamento por hora não é representável no contrato.

## Política de dados ausentes

Dado ausente nunca elimina: sem senioridade (ou `unknown`), modalidade, stack, salário ou data a regra não se aplica. Também não elimina: híbrido sem local conhecido e salário em moeda diferente do piso (não há conversão cambial). Em todos os casos não há violação comprovável; a triagem posterior (score e revisão humana) decide.
