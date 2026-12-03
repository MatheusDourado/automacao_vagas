# ADR 0002 — conectores de descoberta (nível 1)

Data: 03/12/2026. Status: adotado. Fonte: RFC-001 v2, seção 5.1.

## Decisão

`packages/discovery` é biblioteca pura (sem worker nem agendador) com `fetchGreenhouse`, `fetchLever` e `fetchAshby`. Cada uma recebe o id do board/empresa e `{ fetch?, timeoutMs? }` (padrão `globalThis.fetch`, 15 s via `AbortSignal.timeout`), usa apenas endpoints públicos sem autenticação e não escreve no banco. O id é validado com `/^[A-Za-z0-9_-]+$/` antes de montar a URL.

- Cada item é validado com `rawJobSchema` e os fatos com `jobFactsSchema` de `@careerops/contracts`, sem redefini-los. Retorno: `{ accepted: { job, facts }[], rejected }`; item inválido entra em `rejected` com índice, motivo e item original, sem derrubar o lote.
- `facts` só traz o que a API informa: `location`, `workMode`, `salaryMax` e `postedAt`. Lever converte `salaryRange` em `salaryMax` apenas com `max`, `currency` e intervalo `per-month-salary` ou `per-year-salary`. Ashby não tem salário estruturado, então `salaryMax` fica ausente. Ashby sem `workplaceType` deixa `workMode` ausente, pois `isRemote` também é true em vagas híbridas.
- `postedAt`: Lever `createdAt` (epoch ms), Ashby `publishedAt`, Greenhouse `updated_at`, que é a data de atualização, não a de publicação.
- HTTP não-2xx, timeout, JSON inválido ou corpo sem a lista esperada lançam erro (falha do lote inteiro, não de item).
- `company` é o id informado nos três conectores (a listagem não traz o nome). `externalId` do Ashby é o último segmento de `jobUrl`, pois a API documentada não expõe um id; isso não foi verificado numa resposta real.
- Lever: a descrição concatena `descriptionPlain`, `lists[].text`, `lists[].content` e `additionalPlain`, para não perder requisitos.
- `description` pode conter HTML (Greenhouse devolve HTML escapado, Lever `lists[].content` e Ashby fallback são HTML); o consumidor deve sanitizar antes de exibir.
- Paginação: o Lever documenta `skip`/`limit` e a chamada sem `limit` retorna tudo; os conectores não paginam. O contrato `fetch(cursor)` do RFC fica para o orquestrador.
- Os formatos de resposta foram conferidos na documentação oficial em 03/12/2026; os testes usam fixtures sintéticas offline.
