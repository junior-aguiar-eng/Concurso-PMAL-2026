import type { Discipline } from "./types.js";

export const ALLOWED_DISCIPLINES: readonly Discipline[] = [
  "direito_penal_militar",
  "direito_processual_penal_militar",
  "legislacao_pmal",
  "conhecimentos_alagoas",
] as const;

export const DISCIPLINE_LABELS: Record<Discipline, string> = {
  direito_penal_militar: "Direito Penal Militar",
  direito_processual_penal_militar: "Direito Processual Penal Militar",
  legislacao_pmal: "Legislação PMAL",
  conhecimentos_alagoas: "Conhecimentos de Alagoas",
};

export const ERROR_PATTERN_LABELS: Record<string, string> = {
  incorrect_judgment: "Julgamento incorreto",
  exception_omitted: "Exceção omitida",
  competence_confusion: "Confusão de competência",
  deadline_confusion: "Confusão de prazo",
  authority_confusion: "Confusão de autoridade",
  scope_inversion: "Inversão de alcance normativo",
};

export function formatErrorPattern(pattern: string): string {
  return ERROR_PATTERN_LABELS[pattern] ?? pattern.replaceAll("_", " ");
}

export const CONFIDENCE_LABELS: readonly string[] = [
  "0 · chutei",
  "1 · em dúvida",
  "2 · seguro",
  "3 · certeza",
] as const;