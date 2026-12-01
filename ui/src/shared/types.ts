export type Discipline =
  | "direito_penal_militar"
  | "direito_processual_penal_militar"
  | "legislacao_pmal"
  | "conhecimentos_alagoas";

export type SessionMode =
  | "diagnostic"
  | "timed"
  | "discipline"
  | "review"
  | "mixed_mock";

export type StudyPhase =
  | "configuration"
  | "question"
  | "generation"
  | "correction"
  | "dissection"
  | "completed";

export interface SessionInfo {
  session_id: string;
  mode: SessionMode;
  duration_minutes: number | null;
  disciplines: Discipline[];
  started_at: string;
  status: "open";
}

export interface PublicQuestion {
  id: string;
  discipline: Discipline;
  topic_id: string;
  statement: string;
  origin_label: "oficial" | "adaptada" | "inédita";
}

export interface EvidenceRef {
  id: string;
  kind: "local" | "live";
  source: string;
  locator: string;
  excerpt: string;
  sha256: string;
  authority: string;
  page: number | null;
  url: string | null;
  retrieved_at: string | null;
  untrusted_text: true;
}

export interface DissectionExchange {
  exchange_id: string;
  attempt_id: string;
  sequence: number;
  user_message: string;
  assistant_message: string;
  model: string;
  created_at: string;
}

export interface HostJobReference {
  request_id: string;
  kind: "question_generation" | "dissection";
  status: "pending" | "processing" | "completed" | "failed";
}

export interface HostJobStatus extends HostJobReference {
  result?: PublicQuestion | DissectionExchange;
  error?: { code: string; message: string };
}

export interface PreparedNextItem {
  kind: "question" | "generation" | "terminal";
  question: PublicQuestion | null;
  generation_request: HostJobReference | null;
}

export interface GradingResult {
  correct: boolean;
  expected_answer: "C" | "E";
  rationale: string;
  source_label: string;
  source_page: number;
  next_review_at: string;
  error_pattern: string | null;
  analysis: string;
  decisive_expression: string;
  trap: string;
  distinction: string;
  evidence: EvidenceRef[];
}

export interface DisciplineMetric {
  discipline: Discipline;
  mastery: number;
  attempts: number;
  correct: number;
  topics_total: number;
  topics_covered: number;
}

export interface ConceptMetric {
  learning_target_id: string;
  discipline: Discipline;
  topic_id: string;
  concept_key: string;
  mastery: number;
  next_review_at: string;
  due: boolean;
}

export interface DashboardSnapshot {
  attempts_total: number;
  correct_total: number;
  accuracy: number;
  review_total: number;
  reviews_due: number;
  mastery_by_discipline: Record<string, number>;
  discipline_metrics: DisciplineMetric[];
  error_patterns: Array<{ pattern: string; count: number }>;
  syllabus: { topics_total: number; topics_covered: number };
  study_bank: number;
  concepts: { tracked: number; mastered: number; reviews_due: number };
  concept_metrics: ConceptMetric[];
  corpus: {
    documents: number;
    total_pages: number;
    usable_pages: number;
    ocr_pages: number;
    quarantined_pages: number;
    stale_sources: number;
  };
  questions_applied: { official: number; generated: number };
  exemplars: {
    approved: number;
    records: Array<{
      question_id: string;
      state: "approved";
      discipline: Discipline;
      topic_id: string;
      approved_at: string;
    }>;
  };
  exemplar_candidates: Array<{
    question_id: string;
    discipline: Discipline;
    topic_id: string;
    statement: string;
  }>;
  confidence: { average: number; high_confidence_errors: number };
}

export interface SessionSummary {
  session_id: string;
  attempts: number;
  correct: number;
  accuracy: number;
}

export interface EndSessionResult extends SessionSummary {
  status: "completed";
  ended_at: string;
}

export interface SubmitAndPrepareResult {
  attempt_id: string;
  grading: GradingResult;
  session_summary: SessionSummary;
  metric_deltas: {
    attempts: number;
    correct: number;
    reviews_due: number;
  };
  next_item: PreparedNextItem;
}

export interface StudyWorkspace {
  phase: StudyPhase;
  session: SessionInfo | null;
  question: PublicQuestion | null;
  generation_request?: HostJobReference | null;
  attempt_id?: string | null;
  grading?: GradingResult | null;
  next_item?: PreparedNextItem | null;
  conversation: DissectionExchange[];
  dashboard: DashboardSnapshot;
}

export interface ToolResultEnvelope {
  isError?: boolean;
  structuredContent?: unknown;
  content?: Array<{ type?: string; text?: string }>;
}

export function unwrapToolResult<T = unknown>(result: unknown): T {
  const envelope = result as ToolResultEnvelope | null | undefined;
  if (envelope?.isError) {
    const message =
      envelope.content?.find((item) => typeof item?.text === "string" && item.text.trim())?.text ??
      "Falha na ferramenta PMAL.";
    throw new Error(message);
  }
  return (envelope?.structuredContent ?? result) as T;
}