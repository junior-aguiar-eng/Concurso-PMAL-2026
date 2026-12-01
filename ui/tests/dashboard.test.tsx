import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HostDashboard, validateSnapshot, type DashboardAppLike } from "../src/dashboard/DashboardApp.js";
import type { DashboardSnapshot } from "../src/shared/types.js";

function makeSnapshot(overrides: Partial<DashboardSnapshot> = {}): DashboardSnapshot {
  return {
    attempts_total: 4,
    correct_total: 3,
    accuracy: 0.75,
    review_total: 2,
    reviews_due: 1,
    mastery_by_discipline: {},
    discipline_metrics: [
      "direito_penal_militar",
      "direito_processual_penal_militar",
      "legislacao_pmal",
      "conhecimentos_alagoas",
    ].map((discipline) => ({
      discipline: discipline as DashboardSnapshot["discipline_metrics"][number]["discipline"],
      mastery: 0.5,
      attempts: 1,
      correct: 1,
      topics_total: 10,
      topics_covered: 2,
    })),
    error_patterns: [{ pattern: "incorrect_judgment", count: 1 }],
    syllabus: { topics_total: 40, topics_covered: 8 },
    study_bank: 23,
    concepts: { tracked: 2, mastered: 1, reviews_due: 1 },
    concept_metrics: [],
    corpus: {
      documents: 14,
      total_pages: 100,
      usable_pages: 95,
      ocr_pages: 5,
      quarantined_pages: 0,
      stale_sources: 0,
    },
    questions_applied: { official: 2, generated: 2 },
    exemplars: {
      approved: 1,
      records: [
        {
          question_id: "q-exp-1",
          state: "approved",
          discipline: "legislacao_pmal",
          topic_id: "leg.1",
          approved_at: "2026-09-22T12:00:00+00:00",
        },
      ],
    },
    exemplar_candidates: [
      {
        question_id: "q-cand-1",
        discipline: "legislacao_pmal",
        topic_id: "leg.2",
        statement: "Enunciado candidata a exemplar.",
      },
    ],
    confidence: { average: 2.0, high_confidence_errors: 0 },
    ...overrides,
  };
}

describe("DashboardApp via ext-apps", () => {
  afterEach(() => {
    cleanup();
  });

  it("executa pmal_refresh_corpus e recarrega pmal_get_dashboard via bridge ext-apps (sem window.openai)", async () => {
    const initial = makeSnapshot();
    const updated = makeSnapshot({ corpus: { ...initial.corpus, documents: 15 } });
    const callServerTool = vi.fn(async ({ name }: { name: string }) => {
      if (name === "pmal_refresh_corpus") return { structuredContent: { documents_processed: 1 } };
      if (name === "pmal_get_dashboard") return { structuredContent: updated };
      return {};
    });
    let onToolResult: ((result: unknown) => void) | undefined;
    const mockApp: DashboardAppLike = {
      set ontoolresult(handler: ((result: unknown) => void) | null | undefined) { onToolResult = handler ?? undefined; },
      connect: vi.fn(async () => { onToolResult?.({ structuredContent: initial }); }),
      callServerTool,
    };

    render(<HostDashboard appFactory={() => mockApp} />);
    await screen.findByText("PMAL Oficial");
    fireEvent.click(screen.getByRole("tab", { name: "Acervo" }));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar acervo agora" }));

    await waitFor(() => {
      expect(callServerTool).toHaveBeenCalledWith({ name: "pmal_refresh_corpus", arguments: {} });
      expect(callServerTool).toHaveBeenCalledWith({ name: "pmal_get_dashboard", arguments: {} });
      expect(screen.getByText("15")).toBeTruthy();
    });
  });

  it("exibe erro acionável se pmal_set_exemplar falhar", async () => {
    const initial = makeSnapshot();
    let onToolResult: ((result: unknown) => void) | undefined;
    const mockApp: DashboardAppLike = {
      set ontoolresult(handler: ((result: unknown) => void) | null | undefined) { onToolResult = handler ?? undefined; },
      connect: vi.fn(async () => { onToolResult?.({ structuredContent: initial }); }),
      callServerTool: vi.fn(async () => ({
        isError: true,
        content: [{ type: "text", text: "exemplar_not_approved: A questão não é exemplar aprovado." }],
      })),
    };

    render(<HostDashboard appFactory={() => mockApp} />);
    await screen.findByText("PMAL Oficial");
    fireEvent.click(screen.getByRole("tab", { name: "Acervo" }));
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("exemplar_not_approved");
  });

  it("rejeita snapshot com menos de 4 disciplinas", () => {
    expect(() => validateSnapshot({ discipline_metrics: [] })).toThrow(/quatro disciplinas/i);
  });
});
