// pt-BR labels for the dashboard. shortcut: local copy, to be merged with packages/contracts labels.
export const LABELS = {
  status: {
    discovered: "descoberta", filtered_out: "filtrada", below_threshold: "abaixo do corte",
    scored: "pontuada", drafting: "em rascunho", draft_failed: "falha no rascunho",
    pending_approval: "aguardando aprovação", approved: "aprovada", sending: "enviando",
    sent: "enviada", submitted_manually: "candidatura manual", action_failed: "falha no envio", discarded: "descartada", snoozed: "adiada",
  },
  criterion: {
    required: "Requisitos obrigatórios", stack: "Stack principal", seniority: "Senioridade",
    domain: "Domínio", niceToHave: "Desejáveis", preferences: "Preferências",
  },
  source: {
    greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", remoteok: "RemoteOK",
    weworkremotely: "We Work Remotely", workingnomads: "Working Nomads", himalayas: "Himalayas",
    programathor: "ProgramaThor",
  },
  component: { worker: "varredura", bot: "bot", executor: "executor" },
  actor: { worker: "varredura", bot: "bot", executor: "executor", draft: "rascunho", filters: "filtros", import: "importação", painel: "painel", score: "pontuação" },
  mode: { remote: "remoto", hybrid: "híbrido", onsite: "presencial" },
  seniority: { junior: "júnior", pleno: "pleno", senior: "sênior", lead: "líder", staff: "staff", unknown: "não informada" },
  queue: { queued: "na fila", running: "em execução", done: "concluída", failed: "falhou", dry_run: "simulada" },
  approval: { pending: "pendente", approved: "aprovada", rejected: "rejeitada", expired: "expirada", superseded: "substituída" },
  artifact: { cv_pdf: "currículo (PDF)", cv_json: "currículo (dados)", email: "e-mail" },
} as const;

export const label = (group: keyof typeof LABELS, key: string): string =>
  (LABELS[group] as Record<string, string>)[key] ?? key;
