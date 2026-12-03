# ADR 0002 — conectores de descoberta (nível 1)

Data: 03/12/2026. Status: adotado. Fonte: RFC-001 v2, seção 5.1.

## Decisão

`packages/discovery` é biblioteca pura (sem worker nem agendador) com `fetchGreenhouse`, `fetchLever` e `fetchAshby`. Cada uma recebe o id do board/empresa e `{ fetch?, timeoutMs?, company? }` (padrão `globalThis.fetch`, 15 s via `AbortSignal.timeout`), usa apenas endpoints públicos sem autenticação e não escreve no banco. O id é validado com `/^[A-Za-z0-9_-]+$/` antes de montar a URL.

- Cada item é validado com `rawJobSchema` e os fatos com `jobFactsSchema` de `@careerops/contracts`, sem redefini-los. Retorno: `{ accepted: { job, facts }[], rejected }`; item inválido entra em `rejected` com índice, motivo e item original, sem derrubar o lote.
- `facts` só traz o que a API informa: `location`, `workMode`, `salaryMax` e `postedAt`. Lever converte `salaryRange` em `salaryMax` apenas com `max`, `currency` e intervalo `per-month-salary` ou `per-year-salary`. Ashby converte `compensation` em `salaryMax` só no caso inequívoco (um único componente `Salary` com teto, moeda e intervalo `1 YEAR` ou `1 MONTH`); caso contrário `salaryMax` fica ausente. Ashby sem `workplaceType` deixa `workMode` ausente, pois `isRemote` também é true em vagas híbridas.
- `postedAt`: Lever `createdAt` (epoch ms), Ashby `publishedAt`, Greenhouse `first_published` (sem fallback para `updated_at`, que é a data de atualização, não a de publicação).
- HTTP não-2xx, timeout, JSON inválido ou corpo sem a lista esperada lançam erro (falha do lote inteiro, não de item).
- `company` é a option `company` quando informada (não vazia); senão, no Greenhouse, `company_name` da API; senão, o id do board/empresa. `externalId` do Ashby é `id` (UUID das respostas reais), com fallback para o último segmento de `jobUrl`.
- Lever: a descrição concatena `descriptionPlain`, `lists[].text`, `lists[].content` e `additionalPlain`, para não perder requisitos.
- `description` pode conter HTML (Greenhouse devolve HTML escapado, Lever `lists[].content` e Ashby fallback são HTML); o consumidor deve sanitizar antes de exibir.
- Paginação: o Lever documenta `skip`/`limit` e a chamada sem `limit` retorna tudo; os conectores não paginam. O contrato `fetch(cursor)` do RFC fica para o orquestrador.
- Os formatos de resposta foram conferidos na documentação oficial em 03/12/2026; os testes usam fixtures sintéticas offline.

## Achados em respostas reais (03/12/2026)

Um smoke contra 22 boards reais mostrou campos que os conectores não mapeavam; os filtros eliminatórios de `packages/scoring` dependem de `company`, `postedAt`, `location`/`workMode` e `salaryMax`.

- Greenhouse: `postedAt` agora vem de `first_published`; sem ele o fato é omitido, sem fallback para `updated_at` (vaga antiga editada pareceria recente e escaparia da regra de 30 dias). `company` vem de `company_name` da API, com o token do board como último recurso.
- `ConnectorOptions.company` (nos três conectores) tem precedência sobre a API e o token; o chamador passa o nome de exibição de `config/sources.json`.
- Multi-local: Lever `categories.allLocations` e Ashby `secondaryLocations[].location` são unidos ao local principal em `location`, sem repetição, separados por ` | `. Sem mudança de contrato; o filtro de híbrido casa por `includes` normalizado.
- Ashby salário: `compensation.summaryComponents` (ou `compensationTiers[].components`) vira `salaryMax` só com exatamente um componente `Salary` com `maxValue > 0`, `currencyCode` e `interval` `1 YEAR` (year) ou `1 MONTH` (month); caso ambíguo ou outro intervalo omite o fato.
- Ashby `externalId`: usa `id` (UUID presente nas respostas reais); sem ele, mantém o último segmento da `jobUrl`. A troca só importa para dados já persistidos, e ainda não há nenhum.
- Estes achados prevalecem sobre qualquer descrição anterior desta ADR; a seção Decisão já reflete o comportamento atual.
