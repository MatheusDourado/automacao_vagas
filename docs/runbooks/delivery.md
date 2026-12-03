# Entrega GitHub — dev, homol, prod

Repositório público `MatheusDourado/automacao_vagas`, configurado em 03/12/2026 com autorização do usuário. Branch padrão `dev`; não existe `main`.

## Fluxo

1. Branch de trabalho a partir de `dev` (`feat/...`, `fix/...`). Commits em Conventional Commits.
2. PR para `dev` com o template preenchido: Motivo, Critérios de aceite, Evidências, Conflitos, Revisão. Merge por squash; o título do PR vira a mensagem do commit.
3. Promoção: PR `dev → homol`, depois `homol → prod`, por merge commit (squash divergiria as branches). Outras origens são recusadas pelo gate.

## Gates obrigatórios (rulesets, sem bypass)

| Check | O que garante |
|---|---|
| `ci` | `pnpm verify` e `pnpm evals` em Windows e macOS; infraestrutura Python e `tests/` em Windows. macOS roda só em PRs/pushes para homol e prod e via disparo manual (`workflow_dispatch`), por capacidade limitada do macOS arm64 hospedado. Na promoção (base homol/prod) macOS precisa ter `success`: pulado ou cancelado reprova. Não há `push` em dev: o check `ci` desse push teria o mesmo SHA do PR de promoção, com macOS pulado, e satisfaria o ruleset (achado da auditoria Fable da v0.1) |
| `governance` | `scripts/delivery_gate.py`: título Conventional Commits, seções com conteúdo, revisão de IA no HEAD atual, ordem de promoção, nenhuma suíte `pending` para homol/prod |

Rulesets também exigem PR, branch atualizada, threads resolvidas, histórico sem force-push e proíbem deleção. Aprovações exigidas = 0, porque conta única não aprova o próprio PR; a revisão de IA é exigida pelo `governance`.

## Revisão por IA

Aceitas no HEAD atual:

- Copilot code review nativo (ruleset o solicita ao abrir o PR, sem revisar a cada push nem rascunhos). Em 03/12/2026 a conta não obteve revisão do Copilot: pedidos foram ignorados, indicando falta de licença/cota.
- Revisão de agente local (Claude/Codex), autorizada pelo usuário em 03/12/2026: o agente revisa o diff e publica um review do PR no commit HEAD contendo `agent-review: <sha-completo> APROVADO` (ou `REPROVADO`, que bloqueia). Só conta se o autor for OWNER/MEMBER/COLLABORATOR. Limitação: é publicado pela mesma conta do autor, portanto é evidência declarada, mais fraca que um revisor independente.

```powershell
gh pr review <n> --comment --body "agent-review: <sha> APROVADO`n<achados e verificações>"
```

Após novo push, a revisão precisa ser refeita para o novo HEAD. Reviews `DISMISSED` não contam. Cada revisão enviada ou dispensada aciona `governance-review`, que reexecuta o run `governance` do `pull_request` no HEAD: um run separado ficaria em outro check suite e o vermelho original continuaria bloqueando (observado no PR #1).

Limitação conhecida: `pull_request` executa o gate e o `ci.yml` da própria PR, então uma PR pode alterar suas regras. Mitigação: só o dono faz merge, e toda mudança em `.github/` ou `scripts/delivery_gate.py` deve ser apontada na seção Revisão. CODEOWNERS com revisão obrigatória travaria a conta única.

## Suítes de promoção

`.github/promotion-gates.json` lista as suítes exigidas para promoção; qualquer valor diferente de `ci` bloqueia homol/prod. Só se marca `ci` no mesmo PR que adiciona o job real. Hoje todas estão `ci`, inclusive `evals` (passo `pnpm evals` após `pnpm verify` no job `product-windows` do `ci.yml`, que alimenta o agregador `ci`).

`evals` (`pnpm evals`, `evals/run.ts`) mede a qualidade da triagem determinística da v0.1: conectores (Greenhouse, Lever, Ashby) e filtros eliminatórios sobre ~40 vagas públicas reais congeladas em `evals/fixtures/`, rotuladas à mão em `evals/cases.json` (lendo o texto bruto, não a saída dos conectores) com preferências sintéticas em `evals/preferences.json`. Limites: falsas eliminações = 0 (qualquer motivo de eliminação produzido fora dos esperados do rótulo, mesmo escondido atrás de outro motivo válido, ou esperado passa e obtido falha: a política é nunca eliminar sem prova); acurácia da decisão >= 0,9; acurácia de cada fato (workMode, seniority, location, salaryMax, postedAt) >= 0,9 quando há >= 5 rótulos presentes. Offline: fetch injetado, sem rede. Não faz parte de `pnpm test`/`pnpm verify`. Quando houver LLM, evals de prompt estendem esta suíte. Falha de limite é achado real: corrigir o conector/filtro; nunca ajustar rótulos para passar.

## Segurança

Secret scanning e push protection ativos; alertas e atualizações de segurança do Dependabot ativos; Dependabot mensal para npm e Actions em `dev`. Actions fixadas por SHA (exigido pelo repositório), token padrão somente leitura, Actions não aprovam PRs, workflows usam `pull_request` (nunca `pull_request_target`) e leem título/corpo do PR pelo arquivo do evento. E-mail de commits: noreply do GitHub, configurado no repositório local.

## CD

Não há aplicação implantável. A entrega contínua é a promoção revisada entre branches; destino de deploy será definido quando houver worker/bot.
