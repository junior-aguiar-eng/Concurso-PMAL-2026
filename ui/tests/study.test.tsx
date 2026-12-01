import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HostStudy,
  StudyEnvironment,
  type StudyAppLike,
  type StudyBridge,
} from "../src/study/StudyApp.js";
import type { DashboardSnapshot, GradingResult, PublicQuestion, StudyWorkspace } from "../src/shared/types.js";

function makeDashboard(overrides: Partial<DashboardSnapshot> = {}): DashboardSnapshot {
  return {
    attempts_total: 2,
    correct_total: 1,
    accuracy: 0.5,
    review_total: 1,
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
    error_patterns: [{ pattern: "incorrect_judgment", count: 2 }],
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
    questions_applied: { official: 2, generated: 0 },
    exemplars: { approved: 0, records: [] },
    exemplar_candidates: [],
    confidence: { average: 2.0, high_confidence_errors: 0 },
    ...overrides,
  };
}

function makeQuestion(overrides: Partial<PublicQuestion> = {}): PublicQuestion {
  return {
    id: "q-1",
    discipline: "direito_penal_militar",
    topic_id: "dpm.2",
    statement: "Considera-se crime militar em tempo de paz o praticado por militar da ativa contra militar na mesma situação.",
    origin_label: "oficial",
    ...overrides,
  };
}

function makeGrading(overrides: Partial<GradingResult> = {}): GradingResult {
  return {
    correct: true,
    expected_answer: "C",
    rationale: "Nos termos do art. 9º, II, a, do CPM, trata-se de crime militar.",
    source_label: "CPM - DEL1001Compilado",
    source_page: 5,
    next_review_at: "2026-12-05T12:00:00+00:00",
    error_pattern: null,
    analysis: "Análise objetiva do art. 9º do CPM.",
    decisive_expression: "militar da ativa contra militar na mesma situação",
    trap: "Confundir com crime praticado por civil.",
    distinction: "Distinção entre incisos I e II do art. 9º.",
    evidence: [
      {
        id: "ev-local-1",
        kind: "local",
        source: "CPM - DEL1001Compilado",
        locator: "Art. 9º, II, a",
        excerpt: "Art. 9º Consideram-se crimes militares, em tempo de paz, os praticados por militar em situação de atividade.",
        sha256: "a".repeat(64),
        authority: "norma_oficial",
        page: 5,
        url: null,
        retrieved_at: null,
        untrusted_text: true,
      },
      {
        id: "ev-live-1",
        kind: "live",
        source: "planalto",
        locator: "Decreto-Lei 1.001/1969, art. 9º",
        excerpt: "Texto consolidado oficial do Planalto para o art. 9º do CPM.",
        sha256: "b".repeat(64),
        authority: "planalto",
        page: null,
        url: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del1001.htm",
        retrieved_at: "2026-12-01T10:00:00+00:00",
        untrusted_text: true,
      },
    ],
    ...overrides,
  };
}

function makeWorkspace(overrides: Partial<StudyWorkspace> = {}): StudyWorkspace {
  return {
    phase: "configuration",
    session: null,
    question: null,
    generation_request: null,
    attempt_id: null,
    grading: null,
    next_item: null,
    conversation: [],
    dashboard: makeDashboard(),
    ...overrides,
  };
}

function makeBridge(callToolImpl?: StudyBridge["callTool"]): StudyBridge {
  return {
    callTool: vi.fn(callToolImpl ?? (async () => ({}))),
    dispatchJob: vi.fn(async () => {}),
    requestDisplayMode: vi.fn(async () => {}),
  };
}

describe("StudyApp", () => {
  afterEach(() => {
    cleanup();
  });

  it("exibe erro quando ontoolresult entrega isError em vez de travar em Conectando", async () => {
    let onToolResult: ((result: unknown) => void) | undefined;
    const mockApp: StudyAppLike = {
      set ontoolresult(handler: ((result: unknown) => void) | null | undefined) {
        onToolResult = handler ?? undefined;
      },
      connect: vi.fn(async () => {
        onToolResult?.({
          isError: true,
          content: [{ type: "text", text: "database_locked: Banco temporariamente ocupado." }],
        });
      }),
      callServerTool: vi.fn(async () => ({})),
      getHostCapabilities: vi.fn(() => ({ message: {} })),
      sendMessage: vi.fn(async () => ({})),
      requestDisplayMode: vi.fn(async () => ({})),
    };

    render(<HostStudy appFactory={() => mockApp} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("database_locked");
    expect(screen.queryByText(/Conectando ao ambiente PMAL/)).toBeNull();
  });

  it("Tentar novamente após falha de geração solicita novo trabalho em vez de repollar request_id cancelado", async () => {
    const newQuestion = makeQuestion({ id: "q-gen-2", origin_label: "inédita" });
    const statusCalls: string[] = [];
    const bridge = makeBridge(async (name, args) => {
      if (name === "pmal_get_host_job_status") {
        const reqId = String(args.request_id);
        statusCalls.push(reqId);
        if (reqId === "req-failed-1") {
          return {
            request_id: "req-failed-1",
            kind: "question_generation",
            status: "failed",
            error: { code: "generation_failed", message: "Falhou na tentativa anterior." },
          };
        }
        if (reqId === "req-fresh-2") {
          const seen = statusCalls.filter((id) => id === "req-fresh-2").length;
          return seen === 1
            ? { request_id: "req-fresh-2", kind: "question_generation", status: "pending" }
            : { request_id: "req-fresh-2", kind: "question_generation", status: "completed", result: newQuestion };
        }
      }
      if (name === "pmal_open_study_panel") {
        return makeWorkspace({
          phase: "generation",
          session: {
            session_id: "s-1",
            mode: "timed",
            duration_minutes: 30,
            disciplines: [],
            started_at: "2026-12-01T12:00:00+00:00",
            status: "open",
          },
          generation_request: {
            request_id: "req-fresh-2",
            kind: "question_generation",
            status: "pending",
          },
        });
      }
      if (name === "pmal_prefetch_next_item") {
        return { kind: "terminal", question: null, generation_request: null };
      }
      return {};
    });

    const initial = makeWorkspace({
      phase: "generation",
      session: {
        session_id: "s-1",
        mode: "timed",
        duration_minutes: 30,
        disciplines: [],
        started_at: "2026-12-01T12:00:00+00:00",
        status: "open",
      },
      generation_request: {
        request_id: "req-failed-1",
        kind: "question_generation",
        status: "pending",
      },
    });

    render(<StudyEnvironment initial={initial} bridge={bridge} pollIntervalMs={5} maxPollAttempts={4} />);

    const retryBtn = await screen.findByRole("button", { name: "Tentar novamente" });
    const failedCallsBefore = statusCalls.filter((id) => id === "req-failed-1").length;
    fireEvent.click(retryBtn);

    await screen.findByText(newQuestion.statement);
    expect(bridge.callTool).toHaveBeenCalledWith("pmal_open_study_panel", {});
    expect(statusCalls.filter((id) => id === "req-failed-1").length).toBe(failedCallsBefore);
    expect(bridge.dispatchJob).toHaveBeenCalledWith("req-fresh-2");
  });

  it("atualiza métricas do dashboard após corrigir resposta e ao abrir abas secundárias", async () => {
    const question = makeQuestion();
    const updatedDashboard = makeDashboard({ attempts_total: 3, correct_total: 2, accuracy: 2 / 3, reviews_due: 4 });
    const bridge = makeBridge(async (name) => {
      if (name === "pmal_prefetch_next_item") {
        return { kind: "terminal", question: null, generation_request: null };
      }
      if (name === "pmal_submit_and_prepare") {
        return {
          attempt_id: "att-1",
          grading: makeGrading(),
          session_summary: { session_id: "s-1", attempts: 1, correct: 1, accuracy: 1 },
          metric_deltas: { attempts: 1, correct: 1, reviews_due: 4 },
          next_item: { kind: "terminal", question: null, generation_request: null },
        };
      }
      if (name === "pmal_get_dashboard") {
        return updatedDashboard;
      }
      return {};
    });

    const initial = makeWorkspace({
      phase: "question",
      session: {
        session_id: "s-1",
        mode: "timed",
        duration_minutes: 30,
        disciplines: [],
        started_at: "2026-12-01T12:00:00+00:00",
        status: "open",
      },
      question,
    });

    render(<StudyEnvironment initial={initial} bridge={bridge} />);
    fireEvent.click(screen.getByRole("button", { name: "Certo" }));
    fireEvent.click(screen.getByLabelText("Confiança 2"));
    fireEvent.click(screen.getByRole("button", { name: "Corrigir resposta" }));

    await screen.findByText(/Resposta correta/);
    fireEvent.click(screen.getByRole("button", { name: "Métricas" }));

    await waitFor(() => {
      expect(bridge.callTool).toHaveBeenCalledWith("pmal_get_dashboard", {});
      expect(screen.getByText("67%")).toBeTruthy();
      expect(screen.getByText("4")).toBeTruthy();
    });
  });

  it("exibe evidências locais e URLs ao vivo no cartão de correção", async () => {
    const question = makeQuestion();
    const bridge = makeBridge(async () => ({ kind: "terminal", question: null, generation_request: null }));
    const initial = makeWorkspace({
      phase: "correction",
      session: {
        session_id: "s-1",
        mode: "timed",
        duration_minutes: 30,
        disciplines: [],
        started_at: "2026-12-01T12:00:00+00:00",
        status: "open",
      },
      question,
      attempt_id: "att-1",
      grading: makeGrading(),
      next_item: { kind: "terminal", question: null, generation_request: null },
    });

    render(<StudyEnvironment initial={initial} bridge={bridge} />);

    expect(screen.getByText(/Art\. 9º, II, a/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /planalto\.gov\.br/i });
    expect(link.getAttribute("href")).toBe("https://www.planalto.gov.br/ccivil_03/decreto-lei/del1001.htm");
    expect(screen.getByText(/Texto consolidado oficial do Planalto/)).toBeTruthy();
    await waitFor(() => {
      expect(bridge.callTool).toHaveBeenCalledWith("pmal_prefetch_next_item", expect.anything());
    });
  });

  it("Tentar novamente após timeout de processing reconsulta status e reenvia dispatchJob se voltou a pending", async () => {
    const recoveredQuestion = makeQuestion({ id: "q-recovered", origin_label: "inédita" });
    let phase: "stuck" | "recovered" = "stuck";
    let statusCalls = 0;
    const bridge = makeBridge(async (name) => {
      if (name === "pmal_get_host_job_status") {
        statusCalls += 1;
        if (phase === "stuck") {
          return { request_id: "req-stale-1", kind: "question_generation", status: "processing" };
        }
        return statusCalls <= 4
          ? { request_id: "req-stale-1", kind: "question_generation", status: "pending" }
          : { request_id: "req-stale-1", kind: "question_generation", status: "completed", result: recoveredQuestion };
      }
      if (name === "pmal_prefetch_next_item") {
        return { kind: "terminal", question: null, generation_request: null };
      }
      return {};
    });

    const initial = makeWorkspace({
      phase: "generation",
      session: {
        session_id: "s-1",
        mode: "timed",
        duration_minutes: 30,
        disciplines: [],
        started_at: "2026-12-01T12:00:00+00:00",
        status: "open",
      },
      generation_request: {
        request_id: "req-stale-1",
        kind: "question_generation",
        status: "processing",
      },
    });

    render(<StudyEnvironment initial={initial} bridge={bridge} pollIntervalMs={5} maxPollAttempts={2} />);
    const retryBtn = await screen.findByRole("button", { name: "Tentar novamente" });
    phase = "recovered";
    fireEvent.click(retryBtn);

    await screen.findByText(recoveredQuestion.statement);
    expect(bridge.dispatchJob).toHaveBeenCalledWith("req-stale-1");
  });

  it("encerrar sessão limpa r.session, tolera falha de requestDisplayMode, mostra resumo e oferece Nova sessão", async () => {
    const bridge: StudyBridge = {
      callTool: vi.fn(async (name) => {
        if (name === "pmal_prefetch_next_item") {
          return { kind: "terminal", question: null, generation_request: null };
        }
        if (name === "pmal_end_session") {
          return {
            session_id: "s-1",
            status: "completed",
            ended_at: "2026-12-01T12:30:00+00:00",
            attempts: 3,
            correct: 2,
            accuracy: 2 / 3,
          };
        }
        return {};
      }),
      dispatchJob: vi.fn(async () => {}),
      requestDisplayMode: vi.fn(async () => {
        throw new Error("Display mode unsupported");
      }),
    };

    const initial = makeWorkspace({
      phase: "question",
      session: {
        session_id: "s-1",
        mode: "timed",
        duration_minutes: 30,
        disciplines: [],
        started_at: "2026-12-01T12:00:00+00:00",
        status: "open",
      },
      question: makeQuestion(),
    });

    render(<StudyEnvironment initial={initial} bridge={bridge} />);
    fireEvent.click(screen.getByRole("button", { name: "Encerrar sessão" }));

    await screen.findByText("Sessão encerrada");
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).toBeNull();
    expect(screen.getByText("67%")).toBeTruthy();
    expect(screen.getByText("2/3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Iniciar nova sessão" }));
    await screen.findByText("Configurar sessão");
  });

  it("bloqueia aba Métricas durante mixed_mock ativo e libera após encerrar", async () => {
    const bridge = makeBridge(async (name) => {
      if (name === "pmal_prefetch_next_item") {
        return { kind: "terminal", question: null, generation_request: null };
      }
      if (name === "pmal_end_session") {
        return {
          session_id: "s-mock",
          status: "completed",
          ended_at: "2026-12-01T13:00:00+00:00",
          attempts: 0,
          correct: 0,
          accuracy: 0,
        };
      }
      if (name === "pmal_get_dashboard") {
        return makeDashboard();
      }
      return {};
    });

    const initial = makeWorkspace({
      phase: "question",
      session: {
        session_id: "s-mock",
        mode: "mixed_mock",
        duration_minutes: 60,
        disciplines: [],
        started_at: "2026-12-01T12:00:00+00:00",
        status: "open",
      },
      question: makeQuestion(),
    });

    render(<StudyEnvironment initial={initial} bridge={bridge} />);

    const metricsTab = screen.getByRole("button", { name: "Métricas" }) as HTMLButtonElement;
    expect(metricsTab.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Encerrar sessão" }));
    await screen.findByText("Sessão encerrada");
    expect(metricsTab.disabled).toBe(false);
  });

  it("duração vazia no formulário envia 30 e não 0; aprovar exemplar trata erro e desabilita botão", async () => {
    const startedWorkspace = makeWorkspace({
      phase: "correction",
      session: {
        session_id: "s-new",
        mode: "timed",
        duration_minutes: 30,
        disciplines: [],
        started_at: "2026-12-01T12:00:00+00:00",
        status: "open",
      },
      question: makeQuestion(),
      attempt_id: "att-1",
      grading: makeGrading(),
      next_item: { kind: "terminal", question: null, generation_request: null },
    });

    let exemplarAttempts = 0;
    const bridge = makeBridge(async (name) => {
      if (name === "pmal_start_study_session") return startedWorkspace;
      if (name === "pmal_prefetch_next_item") {
        return { kind: "terminal", question: null, generation_request: null };
      }
      if (name === "pmal_set_exemplar") {
        exemplarAttempts += 1;
        if (exemplarAttempts === 1) {
          throw new Error("exemplar_error: Falha temporária ao aprovar.");
        }
        return { question_id: "q-1", state: "approved" };
      }
      return {};
    });

    render(<StudyEnvironment initial={makeWorkspace()} bridge={bridge} />);

    const durationInput = screen.getByLabelText(/Duração/i) as HTMLInputElement;
    fireEvent.change(durationInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Iniciar sessão de estudo" }));

    await screen.findByText(/Resposta correta/);
    expect(bridge.callTool).toHaveBeenCalledWith(
      "pmal_start_study_session",
      expect.objectContaining({ duration_minutes: 30 }),
    );

    const approveBtn = screen.getByRole("button", { name: "Aprovar como exemplar" }) as HTMLButtonElement;
    fireEvent.click(approveBtn);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("exemplar_error");
    expect(approveBtn.disabled).toBe(false);

    fireEvent.click(approveBtn);
    await screen.findByText("Exemplar aprovado.");
    expect(approveBtn.disabled).toBe(true);
  });

  it("aba Acervo oferece Atualizar acervo agora e aba Erros traduz padrões de erro", async () => {
    const refreshedDashboard = makeDashboard({
      corpus: {
        documents: 18,
        total_pages: 140,
        usable_pages: 130,
        ocr_pages: 10,
        quarantined_pages: 0,
        stale_sources: 0,
      },
    });
    const bridge = makeBridge(async (name) => {
      if (name === "pmal_refresh_corpus") return { documents_processed: 4 };
      if (name === "pmal_get_dashboard") return refreshedDashboard;
      return {};
    });

    render(<StudyEnvironment initial={makeWorkspace()} bridge={bridge} />);

    fireEvent.click(screen.getByRole("button", { name: "Erros" }));
    await screen.findByText(/Julgamento incorreto/);
    expect(screen.queryByText(/incorrect_judgment/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Acervo" }));
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar acervo agora" }));

    await waitFor(() => {
      expect(bridge.callTool).toHaveBeenCalledWith("pmal_refresh_corpus", {});
      expect(bridge.callTool).toHaveBeenCalledWith("pmal_get_dashboard", {});
      expect(screen.getByText(/18 documentos/)).toBeTruthy();
    });
  });
});