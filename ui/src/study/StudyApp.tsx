import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { App } from "@modelcontextprotocol/ext-apps";

import {
  CONFIDENCE_LABELS,
  DISCIPLINE_LABELS,
  formatErrorPattern,
} from "../shared/labels.js";
import { PMAL_STYLES } from "../shared/styles.js";
import {
  unwrapToolResult,
  type DissectionExchange,
  type EndSessionResult,
  type GradingResult,
  type HostJobStatus,
  type PreparedNextItem,
  type SessionSummary,
  type StudyWorkspace,
  type SubmitAndPrepareResult,
} from "../shared/types.js";
import { CorrectionPanel } from "./CorrectionPanel.js";
import {
  HostJobError,
  isDashboardSnapshot,
  isDissectionExchange,
  isPublicQuestion,
  makeOperationId,
  pollHostJob,
  type StudyAppLike,
  type StudyBridge,
} from "./hostJob.js";

export type { StudyAppLike, StudyBridge };

type StudyTab = "study" | "metrics" | "syllabus" | "errors" | "corpus";
type GenerationFailureKind = "failed" | "timeout" | null;

const STUDY_TABS: ReadonlyArray<readonly [StudyTab, string]> = [
  ["study", "Estudar"],
  ["metrics", "Métricas"],
  ["syllabus", "Edital"],
  ["errors", "Erros"],
  ["corpus", "Acervo"],
];

export interface StudyEnvironmentProps {
  initial: StudyWorkspace;
  bridge: StudyBridge;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
}

export function StudyEnvironment({
  initial,
  bridge,
  pollIntervalMs = 500,
  maxPollAttempts = 240,
}: StudyEnvironmentProps) {
  const [workspace, setWorkspace] = useState<StudyWorkspace>(initial);
  const [tab, setTab] = useState<StudyTab>("study");
  const [answer, setAnswer] = useState<"C" | "E" | null>(null);
  const [confidence, setConfidence] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);
  const [genFailureKind, setGenFailureKind] = useState<GenerationFailureKind>(null);
  const [grading, setGrading] = useState<GradingResult | null>(initial.grading ?? null);
  const [attemptId, setAttemptId] = useState<string | null>(initial.attempt_id ?? null);
  const [nextItem, setNextItem] = useState<PreparedNextItem | null>(initial.next_item ?? null);
  const [questionInput, setQuestionInput] = useState("");
  const [conversation, setConversation] = useState<DissectionExchange[]>(initial.conversation);
  const [exemplarStatus, setExemplarStatus] = useState("");
  const [exemplarBusy, setExemplarBusy] = useState(false);
  const [exemplarApproved, setExemplarApproved] = useState(false);
  const [sessionSummary, setSessionSummary] = useState<SessionSummary | null>(null);
  const [error, setError] = useState("");

  const prefetchedRef = useRef<Set<string>>(new Set());
  const activeGenerationRef = useRef<string | null>(null);
  const previousInitialRef = useRef<StudyWorkspace>(initial);

  const isBusy = busy || generating;
  const metricsLocked =
    workspace.session?.mode === "mixed_mock" && workspace.phase !== "completed";

  const safeRequestDisplayMode = useCallback(
    async (mode: "inline" | "fullscreen") => {
      try {
        await bridge.requestDisplayMode(mode);
      } catch {
        // Alguns clientes MCP não suportam alteração de modo de exibição.
      }
    },
    [bridge],
  );

  useEffect(() => {
    if (previousInitialRef.current === initial) return;
    previousInitialRef.current = initial;
    setWorkspace(initial);
    setGrading(initial.grading ?? null);
    setAttemptId(initial.attempt_id ?? null);
    setNextItem(initial.next_item ?? null);
    setConversation(initial.conversation);
    setAnswer(null);
    setConfidence(null);
    setExemplarStatus("");
    setExemplarApproved(false);
    setGenFailureKind(null);
    setError("");
  }, [initial]);

  useEffect(() => {
    if (workspace.session) {
      void safeRequestDisplayMode("fullscreen");
    }
  }, []);

  useEffect(() => {
    if (metricsLocked && tab === "metrics") {
      setTab("study");
    }
  }, [metricsLocked, tab]);

  useEffect(() => {
    const question = workspace.question;
    if (!workspace.session || !question || prefetchedRef.current.has(question.id)) {
      return;
    }
    prefetchedRef.current.add(question.id);
    bridge
      .callTool("pmal_prefetch_next_item", {
        session_id: workspace.session.session_id,
        current_question_id: question.id,
      })
      .then((prepared) => {
        setNextItem(prepared as PreparedNextItem);
      })
      .catch(() => {
        // Pré-carregamento é oportunista; submit_and_prepare garante o próximo item.
      });
  }, [bridge, workspace.question?.id, workspace.session?.session_id]);

  useEffect(() => {
    const request = workspace.generation_request;
    if (workspace.phase !== "generation" || !request) return;
    if (activeGenerationRef.current === request.request_id) return;

    let cancelled = false;
    activeGenerationRef.current = request.request_id;
    setGenerating(true);
    setGenFailureKind(null);
    setError("");

    pollHostJob(bridge, request.request_id, pollIntervalMs, maxPollAttempts)
      .then((status) => {
        if (cancelled) return;
        if (!isPublicQuestion(status.result)) {
          throw new HostJobError(
            "failed",
            "O trabalho terminou sem uma questão pública válida.",
          );
        }
        const generated = status.result;
        setWorkspace((prev) => ({
          ...prev,
          phase: "question",
          question: generated,
          generation_request: null,
        }));
      })
      .catch((err) => {
        if (cancelled) return;
        const kind: GenerationFailureKind =
          err instanceof HostJobError ? err.kind : "failed";
        setGenFailureKind(kind);
        setError(
          err instanceof Error
            ? err.message
            : "A geração não retornou dentro do painel.",
        );
      })
      .finally(() => {
        if (activeGenerationRef.current === request.request_id) {
          activeGenerationRef.current = null;
        }
        if (!cancelled) {
          setGenerating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    bridge,
    maxPollAttempts,
    pollIntervalMs,
    retryCounter,
    workspace.generation_request?.request_id,
    workspace.phase,
  ]);

  const refreshDashboard = useCallback(async () => {
    try {
      const fresh = await bridge.callTool("pmal_get_dashboard", {});
      if (isDashboardSnapshot(fresh)) {
        setWorkspace((prev) => ({ ...prev, dashboard: fresh }));
      }
    } catch {
      // Mantém último snapshot disponível quando atualização em segundo plano falha.
    }
  }, [bridge]);

  const handleSelectTab = (nextTab: StudyTab) => {
    if (nextTab === "metrics" && metricsLocked) return;
    setTab(nextTab);
    if (nextTab !== "study") {
      void refreshDashboard();
    }
  };

  const handleStartSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;
    setBusy(true);
    setError("");

    const formData = new FormData(event.currentTarget);
    const disciplines = formData.getAll("discipline").map(String);
    const rawDuration = String(formData.get("duration") ?? "").trim();
    const parsedDuration = rawDuration === "" ? Number.NaN : Number(rawDuration);
    const durationMinutes =
      Number.isFinite(parsedDuration) && parsedDuration >= 1 && parsedDuration <= 480
        ? Math.trunc(parsedDuration)
        : 30;

    try {
      const started = (await bridge.callTool("pmal_start_study_session", {
        mode: String(formData.get("mode") ?? "timed"),
        duration_minutes: durationMinutes,
        disciplines: disciplines.length ? disciplines : undefined,
        operation_id: makeOperationId(),
      })) as StudyWorkspace;

      prefetchedRef.current.clear();
      setWorkspace(started);
      setAnswer(null);
      setConfidence(null);
      setGrading(started.grading ?? null);
      setAttemptId(started.attempt_id ?? null);
      setNextItem(started.next_item ?? null);
      setConversation(started.conversation ?? []);
      setQuestionInput("");
      setExemplarStatus("");
      setExemplarApproved(false);
      setSessionSummary(null);
      setGenFailureKind(null);
      setTab("study");
      await safeRequestDisplayMode("fullscreen");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível iniciar a sessão.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRetryGeneration = async () => {
    if (isBusy) return;
    setError("");
    if (genFailureKind === "timeout" && workspace.generation_request) {
      setGenFailureKind(null);
      setRetryCounter((count) => count + 1);
      return;
    }

    setBusy(true);
    try {
      const resumed = (await bridge.callTool("pmal_open_study_panel", {})) as StudyWorkspace;
      setGenFailureKind(null);
      setWorkspace(resumed);
      setGrading(resumed.grading ?? null);
      setAttemptId(resumed.attempt_id ?? null);
      setNextItem(resumed.next_item ?? null);
      setConversation(resumed.conversation ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível solicitar uma nova questão.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAnswer = async () => {
    if (busy || !workspace.session || !workspace.question || !answer || confidence === null) {
      return;
    }
    setBusy(true);
    setError("");
    const id = makeOperationId();
    try {
      const response = (await bridge.callTool("pmal_submit_and_prepare", {
        session_id: workspace.session.session_id,
        question_id: workspace.question.id,
        answer,
        confidence,
        attempt_id: id,
      })) as SubmitAndPrepareResult;

      setAttemptId(response.attempt_id);
      setGrading(response.grading);
      setNextItem(response.next_item);
      setSessionSummary(response.session_summary);
      setExemplarStatus("");
      setExemplarApproved(false);
      setWorkspace((prev) => {
        const attemptsTotal = prev.dashboard.attempts_total + response.metric_deltas.attempts;
        const correctTotal = prev.dashboard.correct_total + response.metric_deltas.correct;
        const accuracy = attemptsTotal > 0 ? correctTotal / attemptsTotal : prev.dashboard.accuracy;
        return {
          ...prev,
          phase: "correction",
          dashboard: {
            ...prev.dashboard,
            attempts_total: attemptsTotal,
            correct_total: correctTotal,
            accuracy,
            reviews_due: response.metric_deltas.reviews_due,
          },
        };
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível corrigir a resposta.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDissect = async () => {
    if (busy || !attemptId || !grading || !workspace.question || !questionInput.trim()) {
      return;
    }
    setBusy(true);
    setError("");
    const message = questionInput.trim();
    const requestId = makeOperationId();
    try {
      const job = (await bridge.callTool("pmal_request_dissection_job", {
        attempt_id: attemptId,
        request_id: requestId,
        user_message: message,
      })) as HostJobStatus;

      const completed = await pollHostJob(
        bridge,
        job.request_id,
        pollIntervalMs,
        maxPollAttempts,
      );
      if (!isDissectionExchange(completed.result)) {
        throw new Error("A dissecação terminou sem resposta válida.");
      }
      const exchange = completed.result;
      setConversation((prev) => [...prev, exchange]);
      setQuestionInput("");
      setWorkspace((prev) => ({ ...prev, phase: "dissection" }));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "A dissecação não retornou dentro do painel.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleNextQuestion = () => {
    if (!nextItem) return;
    if (nextItem.kind === "terminal") {
      setWorkspace((prev) => ({
        ...prev,
        phase: "completed",
        session: null,
        question: null,
        generation_request: null,
      }));
      return;
    }
    setAnswer(null);
    setConfidence(null);
    setGrading(null);
    setAttemptId(null);
    setConversation([]);
    setNextItem(null);
    setExemplarStatus("");
    setExemplarApproved(false);
    setGenFailureKind(null);
    setError("");

    if (nextItem.kind === "generation" && nextItem.generation_request) {
      setWorkspace((prev) => ({
        ...prev,
        phase: "generation",
        question: null,
        generation_request: nextItem.generation_request,
      }));
      return;
    }
    setWorkspace((prev) => ({
      ...prev,
      phase: "question",
      question: nextItem.question,
      generation_request: null,
    }));
  };

  const handleApproveExemplar = async () => {
    if (!workspace.question || exemplarBusy || exemplarApproved) return;
    setExemplarBusy(true);
    setError("");
    try {
      await bridge.callTool("pmal_set_exemplar", {
        question_id: workspace.question.id,
        action: "approve",
      });
      setExemplarApproved(true);
      setExemplarStatus("Exemplar aprovado.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível aprovar a questão como exemplar.",
      );
    } finally {
      setExemplarBusy(false);
    }
  };

  const handleEndSession = async () => {
    if (!workspace.session || isBusy) return;
    setBusy(true);
    setError("");
    try {
      const ended = (await bridge.callTool("pmal_end_session", {
        session_id: workspace.session.session_id,
        operation_id: makeOperationId(),
      })) as EndSessionResult;
      setSessionSummary({
        session_id: ended.session_id,
        attempts: ended.attempts,
        correct: ended.correct,
        accuracy: ended.accuracy,
      });
      await safeRequestDisplayMode("inline");
      setWorkspace((prev) => ({
        ...prev,
        phase: "completed",
        session: null,
        question: null,
        generation_request: null,
      }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível encerrar a sessão.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleStartNewSession = () => {
    prefetchedRef.current.clear();
    setAnswer(null);
    setConfidence(null);
    setGrading(null);
    setAttemptId(null);
    setNextItem(null);
    setConversation([]);
    setQuestionInput("");
    setExemplarStatus("");
    setExemplarApproved(false);
    setSessionSummary(null);
    setGenFailureKind(null);
    setError("");
    setTab("study");
    setWorkspace((prev) => ({
      ...prev,
      phase: "configuration",
      session: null,
      question: null,
      generation_request: null,
      attempt_id: null,
      grading: null,
      next_item: null,
      conversation: [],
    }));
  };

  const handleRefreshCorpus = async () => {
    if (isBusy) return;
    setBusy(true);
    setError("");
    try {
      await bridge.callTool("pmal_refresh_corpus", {});
      const refreshed = await bridge.callTool("pmal_get_dashboard", {});
      if (isDashboardSnapshot(refreshed)) {
        setWorkspace((prev) => ({ ...prev, dashboard: refreshed }));
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível atualizar o acervo.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="study-shell">
      <style>{PMAL_STYLES}</style>
      <header className="study-header">
        <div>
          <p className="eyebrow">Treinador local-first</p>
          <h1>PMAL Oficial</h1>
        </div>
        {workspace.session && (
          <button
            className="text-button"
            type="button"
            onClick={() => {
              void handleEndSession();
            }}
            disabled={isBusy}
          >
            Encerrar sessão
          </button>
        )}
      </header>

      <nav className="tabs" aria-label="Áreas do ambiente">
        {STUDY_TABS.map(([id, label]) => {
          const disabled = id === "metrics" && metricsLocked;
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              title={
                disabled
                  ? "Métricas ficam disponíveis após o encerramento do simulado misto."
                  : undefined
              }
              aria-current={tab === id ? "page" : undefined}
              onClick={() => handleSelectTab(id)}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {isBusy && (
        <div className="operation" role="status">
          Processando…
        </div>
      )}

      {tab === "study" && (
        <section className="study-stage">
          {workspace.phase === "configuration" && (
            <form className="config-card" onSubmit={(event) => void handleStartSession(event)}>
              <h2>Configurar sessão</h2>
              <p className="hint">
                Escolha o modo e o tempo. Sem disciplina marcada, o treino mistura as quatro. Cada
                questão inédita é formulada pelo tutor a partir do seu acervo, e a revisão é
                agendada conforme a confiança que você declarar.
              </p>
              <label>
                Modo
                <select name="mode" defaultValue="timed">
                  <option value="timed">
                    Treino cronometrado — prioriza revisões, pontos fracos e temas mais cobrados
                  </option>
                  <option value="diagnostic">Diagnóstico — só itens ainda não respondidos</option>
                  <option value="review">Revisão — apenas itens com revisão vencida</option>
                  <option value="mixed_mock">
                    Simulado misto — as quatro disciplinas, métricas só no fim
                  </option>
                </select>
              </label>
              <label>
                Duração (minutos)
                <input name="duration" type="number" min="1" max="480" defaultValue="30" />
              </label>
              <fieldset>
                <legend>Disciplinas (opcional)</legend>
                {Object.entries(DISCIPLINE_LABELS).map(([key, label]) => (
                  <label key={key}>
                    <input type="checkbox" name="discipline" value={key} />
                    {label}
                  </label>
                ))}
              </fieldset>
              <button className="primary" type="submit" disabled={isBusy}>
                Iniciar sessão de estudo
              </button>
            </form>
          )}

          {workspace.phase === "generation" && (
            <article className="question-card" aria-live="polite">
              <h2>Preparando questão inédita</h2>
              <p>
                {generating
                  ? "O tutor está formulando o item a partir das evidências selecionadas."
                  : "A geração foi interrompida antes de produzir a questão."}
              </p>
              {!generating && error && (
                <button
                  className="primary"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void handleRetryGeneration();
                  }}
                >
                  Tentar novamente
                </button>
              )}
            </article>
          )}

          {workspace.phase === "completed" && (
            <article className="question-card">
              <h2>Sessão encerrada</h2>
              <p>
                Seu progresso foi salvo. As revisões programadas aparecerão nas próximas sessões.
              </p>
              {sessionSummary && (
                <div className="summary-grid" aria-label="Resumo da sessão">
                  <article>
                    <strong>{Math.round(sessionSummary.accuracy * 100)}%</strong>
                    <span>aproveitamento na sessão</span>
                  </article>
                  <article>
                    <strong>
                      {sessionSummary.correct}/{sessionSummary.attempts}
                    </strong>
                    <span>acertos em questões respondidas</span>
                  </article>
                  <article>
                    <strong>{workspace.dashboard.reviews_due}</strong>
                    <span>revisões vencidas</span>
                  </article>
                </div>
              )}
              <button className="primary" type="button" onClick={handleStartNewSession}>
                Iniciar nova sessão
              </button>
            </article>
          )}

          {workspace.question && (
            <div className="study-grid">
              <article className="question-card">
                <div className="question-meta">
                  <span>{DISCIPLINE_LABELS[workspace.question.discipline]}</span>
                  <span>{workspace.question.origin_label}</span>
                </div>
                <h2>Julgue o item — Certo ou Errado</h2>
                <p className="statement">{workspace.question.statement}</p>

                {!grading && (
                  <>
                    <div className="answer-buttons" role="group" aria-label="Resposta">
                      <button
                        type="button"
                        aria-pressed={answer === "C"}
                        onClick={() => setAnswer("C")}
                      >
                        Certo
                      </button>
                      <button
                        type="button"
                        aria-pressed={answer === "E"}
                        onClick={() => setAnswer("E")}
                      >
                        Errado
                      </button>
                    </div>
                    <fieldset className="confidence">
                      <legend>
                        Qual a sua confiança? Ela define quando o item volta para revisão.
                      </legend>
                      {[0, 1, 2, 3].map((level) => (
                        <label key={level}>
                          <input
                            type="radio"
                            name="confidence"
                            aria-label={`Confiança ${level}`}
                            checked={confidence === level}
                            onChange={() => setConfidence(level)}
                          />
                          {CONFIDENCE_LABELS[level]}
                        </label>
                      ))}
                    </fieldset>
                    <button
                      className="primary"
                      type="button"
                      disabled={isBusy || !answer || confidence === null}
                      onClick={() => {
                        void handleSubmitAnswer();
                      }}
                    >
                      Corrigir resposta
                    </button>
                  </>
                )}
              </article>

              {grading && (
                <CorrectionPanel
                  grading={grading}
                  nextItem={nextItem}
                  conversation={conversation}
                  questionInput={questionInput}
                  onQuestionInputChange={setQuestionInput}
                  onDissect={() => {
                    void handleDissect();
                  }}
                  onApproveExemplar={() => {
                    void handleApproveExemplar();
                  }}
                  onNextQuestion={handleNextQuestion}
                  isBusy={isBusy}
                  exemplarBusy={exemplarBusy}
                  exemplarApproved={exemplarApproved}
                  exemplarStatus={exemplarStatus}
                />
              )}
            </div>
          )}
        </section>
      )}

      {tab === "metrics" && !metricsLocked && (
        <section className="summary-grid">
          <article>
            <strong>{workspace.dashboard.attempts_total}</strong>
            <span>respostas</span>
          </article>
          <article>
            <strong>{Math.round(workspace.dashboard.accuracy * 100)}%</strong>
            <span>aproveitamento</span>
          </article>
          <article>
            <strong>{workspace.dashboard.reviews_due}</strong>
            <span>revisões vencidas</span>
          </article>
        </section>
      )}

      {tab === "syllabus" && (
        <section className="secondary-card">
          <h2>Edital</h2>
          {workspace.dashboard.discipline_metrics.map((item) => (
            <p key={item.discipline}>
              {DISCIPLINE_LABELS[item.discipline]}{" "}
              <strong>
                {item.topics_covered}/{item.topics_total}
              </strong>
            </p>
          ))}
        </section>
      )}

      {tab === "errors" && (
        <section className="secondary-card">
          <h2>Padrões de erro</h2>
          {workspace.dashboard.error_patterns.length > 0 ? (
            workspace.dashboard.error_patterns.map((item) => (
              <p key={item.pattern}>
                <span>{formatErrorPattern(item.pattern)}</span>
                <strong>{item.count}</strong>
              </p>
            ))
          ) : (
            <p>Nenhum padrão registrado.</p>
          )}
        </section>
      )}

      {tab === "corpus" && (
        <section className="secondary-card">
          <div className="section-heading">
            <h2>Acervo</h2>
            <button
              className="action-button"
              type="button"
              disabled={isBusy}
              onClick={() => {
                void handleRefreshCorpus();
              }}
            >
              Atualizar acervo agora
            </button>
          </div>
          <p>
            <span>
              {workspace.dashboard.corpus.documents} documentos ·{" "}
              {workspace.dashboard.corpus.total_pages} páginas ·{" "}
              {workspace.dashboard.study_bank} questões validadas
            </span>
          </p>
        </section>
      )}
    </main>
  );
}

const defaultStudyAppFactory = (): StudyAppLike =>
  new App({ name: "pmal-study", version: "0.5.0" }, {}, { autoResize: true }) as unknown as StudyAppLike;

export function HostStudy({
  appFactory = defaultStudyAppFactory,
}: {
  appFactory?: () => StudyAppLike;
} = {}) {
  const [workspace, setWorkspace] = useState<StudyWorkspace | null>(null);
  const [bridge, setBridge] = useState<StudyBridge | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const app = appFactory();
    app.ontoolresult = (result: unknown) => {
      if (!active) return;
      try {
        const parsed = unwrapToolResult<StudyWorkspace>(result);
        if (parsed?.phase && parsed?.dashboard) {
          setWorkspace(parsed);
          setError("");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Falha ao carregar o ambiente PMAL.");
      }
    };

    app
      .connect()
      .then(() => {
        if (!active) return;
        setBridge({
          callTool: async (name, args) =>
            unwrapToolResult(await app.callServerTool({ name, arguments: args })),
          dispatchJob: async (requestId) => {
            if (!app.getHostCapabilities?.()?.message) {
              throw new Error(
                "Este cliente não permite que o painel envie trabalhos ao agente.",
              );
            }
            await app.sendMessage({
              role: "user",
              content: [
                {
                  type: "text",
                  text: `[Painel do Treinador PMAL — ação do estudante] Processe o trabalho ${requestId}: chame pmal_claim_host_job com request_id "${requestId}" e conclua com a ferramenta pmal_complete_* indicada. O gabarito e a correção são exibidos no painel depois que eu responder, por isso não os repita no chat.`,
                },
              ],
            });
          },
          requestDisplayMode: async (mode) => {
            try {
              await app.requestDisplayMode({ mode });
            } catch {
              // Ignora se o host não suportar alteração de display mode.
            }
          },
        });
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Não foi possível conectar o painel ao cliente.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [appFactory]);

  if (error && !workspace) {
    return (
      <main className="study-shell">
        <style>{PMAL_STYLES}</style>
        <p className="error-banner" role="alert">
          {error}
        </p>
      </main>
    );
  }

  if (!workspace || !bridge) {
    return (
      <main className="study-shell">
        <style>{PMAL_STYLES}</style>
        <p className="empty">Conectando ao ambiente PMAL…</p>
      </main>
    );
  }

  return <StudyEnvironment initial={workspace} bridge={bridge} />;
}