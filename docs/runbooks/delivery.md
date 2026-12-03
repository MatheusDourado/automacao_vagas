# Entrega GitHub — dev, homol, prod

Repositório público `MatheusDourado/automacao_vagas`, configurado em 03/12/2026 com autorização do usuário. Branch padrão `dev`; não existe `main`.

## Fluxo

1. Branch de trabalho a partir de `dev` (`feat/...`, `fix/...`). Commits em Conventional Commits.
2. PR para `dev` com o template preenchido: Motivo, Critérios de aceite, Evidências, Conflitos, Revisão. Merge por squash; o título do PR vira a mensagem do commit.
3. Promoção: PR `dev → homol`, depois `homol → prod`, por merge commit (squash divergiria as branches). Outras origens são recusadas pelo gate.

## Gates obrigatórios (rulesets, sem bypass)

| Check | O que garante |
|---|---|
| `ci` | `pnpm verify` (lint, tipos, unitários, contratos, regressivos) em Windows e macOS; infraestrutura Python e `tests/` em Windows |
| `governance` | `scripts/delivery_gate.py`: título Conventional Commits, seções com conteúdo, revisão do Copilot no HEAD atual, ordem de promoção, nenhuma suíte `pending` para homol/prod |

Rulesets também exigem PR, branch atualizada, threads resolvidas, histórico sem force-push e proíbem deleção. Aprovações exigidas = 0, porque conta única não aprova o próprio PR; a revisão independente é a do Copilot, exigida pelo `governance`.

## Revisão por IA

Copilot code review nativo: solicitado ao abrir o PR; não revisa a cada push nem rascunhos (economia de cota). Após novo push, solicite nova revisão do Copilot; o gate falha enquanto a última revisão não for do HEAD atual. Sem licença ou cota, o PR fica bloqueado: não há aprovação substituta.

## Suítes pendentes

`.github/promotion-gates.json` lista as suítes exigidas para promoção. `evals` e `ords` estão `pending`: bloqueiam homol/prod até existirem jobs reais no CI. O significado de `ords` aguarda confirmação do usuário.

## Segurança

Secret scanning e push protection ativos; alertas e atualizações de segurança do Dependabot ativos; Dependabot mensal para npm e Actions em `dev`. Actions fixadas por SHA (exigido pelo repositório), token padrão somente leitura, Actions não aprovam PRs, workflows usam `pull_request` (nunca `pull_request_target`) e leem título/corpo do PR pelo arquivo do evento. E-mail de commits: noreply do GitHub, configurado no repositório local.

## CD

Não há aplicação implantável. A entrega contínua é a promoção revisada entre branches; destino de deploy será definido quando houver worker/bot.
