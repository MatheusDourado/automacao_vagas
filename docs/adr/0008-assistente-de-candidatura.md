# ADR 0008 — assistente de candidatura (dry-run, sem clique final)

Data: 03/12/2026. Status: adotado (dry-run).

## Decisão

- Depois que o executor envia o e-mail de teste, o bot (sweep de 60 s, `singleFlight` próprio) roda o assistente para a candidatura `sent` cuja URL casa com um adaptador (`*.gupy.io`, `programathor.com.br`). Janela de 30 min após o envio; uma execução por candidatura (evento `actor=assistant`).
- O assistente (Playwright, Chromium headless por padrão, `ORCA_ASSIST_HEADED=1` para depurar) abre a vaga no perfil persistente `.local/browser-profile`, clica em "Candidatar-se", preenche nome, e-mail, telefone e LinkedIn do perfil mestre, anexa o `cv.pdf` e PARA. Tira screenshot (`<dataRoot>/artifacts/assistant/`) e envia ao Telegram (`sendPhoto`) com o link e o lembrete "Revise e toque em Enviar na plataforma; depois use ✔️ Já me candidatei".
- **Nunca há clique final de envio, em nenhum modo.** `isFinalSubmit` (enviar, finalizar, concluir, submit, send) é verificado em `guardedClick`, o único ponto de clique do pacote (teste lê os fontes e proíbe `.click(`/`.press(` fora de `guard.ts`). O assistente também não avança passos quando há um botão final visível. Sem a execução real (ADR 0005) nada muda: `ORCA_DRY_RUN=0` continua recusado.
- Perguntas personalizadas não são respondidas: campos vazios visíveis são listados no evento e na mensagem.
- Login, captcha e 2FA nunca são contornados: URL/campo de senha/texto de verificação levam ao status "precisa de login" (mensagem: "precisa de login/ação manual") com screenshot.
- Login feito uma vez por `node scripts/browser_login.ts` (janela real, no perfil persistente; credenciais ficam só nesse perfil).
- Adaptador `generic`: só abre a URL e fotografa (uso manual via `scripts/assist_url.ts`).
- LinkedIn fica fora (proibição de automação nos termos e risco de bloqueio da conta). Indeed/Glassdoor/Catho idem por ora.

## Limites e riscos

Automatizar navegação logada pode violar os termos de uso de Gupy e ProgramaThor; termos NÃO revisados, risco aceito apenas para uso pessoal, sem envio. Seletores por papel/texto em português não foram validados contra o fluxo real logado (só fixture local e uma página pública para o adaptador `generic`); o ProgramaThor usa o mesmo motor com outro texto de botão, sem validação. "Continuar/Próximo" é clicado (até 4 passos); um fluxo que envie ao continuar seria um risco residual, mitigado só pela regra do botão final visível. O perfil do navegador não pode ser aberto por dois processos ao mesmo tempo (login manual com o bot rodando falha a execução do assistente como "erro").
