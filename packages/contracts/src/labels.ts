import type { ApplicationStatus } from "./application.ts";

const STATUS: Record<ApplicationStatus, string> = {
  discovered: "descoberta",
  filtered_out: "filtrada",
  scored: "pontuada",
  below_threshold: "abaixo do corte",
  drafting: "rascunho",
  draft_failed: "falha no rascunho",
  pending_approval: "aguardando aprovação",
  approved: "aprovada",
  discarded: "descartada",
  snoozed: "adiada",
  sending: "enviando",
  sent: "enviada",
  submitted_manually: "candidatura manual",
  action_failed: "falha no envio",
};

const CRITERIA: Record<string, string> = {
  required: "Requisitos obrigatórios",
  stack: "Stack principal",
  seniority: "Senioridade",
  domain: "Domínio",
  niceToHave: "Desejáveis",
  preferences: "Preferências",
};

/** pt-BR label for an application status; unknown values pass through. */
export const statusLabel = (status: string): string =>
  STATUS[status as ApplicationStatus] ?? status;

/** pt-BR label for a scoring criterion name; unknown values pass through. */
export const criterionLabel = (name: string): string => CRITERIA[name] ?? name;
