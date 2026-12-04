// Login único no perfil do assistente de candidatura. Uso: node scripts/browser_login.ts
// Abre o Chromium (com janela) no perfil persistente e espera você fechá-lo.

import { openLogin } from "../packages/apply/src/login.ts";
import { browserProfileDir } from "./lib/env.ts";

console.log(
  "Faça login no Gupy (aba 1) e no ProgramaThor (aba 2: botão Entrar); depois feche a janela.",
);
await openLogin(browserProfileDir());
