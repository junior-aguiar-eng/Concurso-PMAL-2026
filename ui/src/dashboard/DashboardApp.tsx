import { useEffect, useRef, useState } from "react";
import { App } from "@modelcontextprotocol/ext-apps";

import { ALLOWED_DISCIPLINES, DISCIPLINE_LABELS, formatErrorPattern } from "../shared/labels.js";
import { PMAL_STYLES } from "../shared/styles.js";
import { unwrapToolResult, type DashboardSnapshot, type Discipline } from "../shared/types.js";

type DashboardTab = "today" | "syllabus" | "performance" | "errors" | "corpus";

const TABS: ReadonlyArray<readonly [DashboardTab, string]> = [
  ["today", "Hoje"],
  ["syllabus", "Edital"],
  ["performance", "Desempenho"],
  ["errors", "Erros"],
  ["corpus", "Acervo"],
];

interface OpenAIBridge {
  toolOutput?: unknown;
  callTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
}

interface WindowWithOpenAI extends Window {
  openai?: OpenAIBridge;
}

export interface DashboardAppLike {
  ontoolresult?: ((result: unknown) => void) | null;
  connect(): Promise<unknown>;
  callServerTool(params: { name: string; arguments: Record<string, unknown> }): Promise<unknown>;
}

function assertNonNegativeNumber(value: unknown, field: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Valor inválido no painel: ${field}`);
  }
}

export function validateSnapshot(input: unknown): DashboardSnapshot {
  if (!input || typeof input !== "object") {
    throw new Error("Snapshot inválido.");
  }
  const snapshot = input as DashboardSnapshot;
  if (!Array.isArray(snapshot.discipline_metrics) || snapshot.discipline_metrics.length !== 4) {
    throw new Error("O painel exige exatamente quatro disciplinas.");
  }
  const seen = new Set<Discipline>(snapshot.discipline_metrics.map((item) => item.discipline));
  if (
    ALLOWED_DISCIPLINES.some((discipline) => !seen.has(discipline)) ||
    snapshot.discipline_metrics.some((item) => !ALLOWED_DISCIPLINES.includes(item.discipline))
  ) {
    throw new Error("Disciplina fora do recorte do painel.");
  }
  for (const key of [
    "attempts_total",
    "correct_total",
    "accuracy",
    "review_total",
    "reviews_due",
    "study_bank",
  ] as const) {
    assertNonNegativeNumber(snapshot[key], key);
  }
  if (!snapshot.syllabus) {
    throw new Error("Métricas do edital ausentes.");
  }
  assertNonNegativeNumber(snapshot.syllabus.topics_total, "syllabus.topics_total");
  assertNonNegativeNumber(snapshot.syllabus.topics_covered, "syllabus.topics_covered");
  if (!Array.isArray(snapshot.error_patterns)) {
    throw new Error("Padrões de erro inválidos.");
  }
  if (
    !snapshot.corpus ||
    !snapshot.concepts ||
    !snapshot.questions_applied ||
    !snapshot.exemplars ||
    !Array.isArray(snapshot.exemplar_candidates) ||
    !Array.isArray(snapshot.concept_metrics)
  ) {
    throw new Error("Métricas do acervo ausentes.");
  }
  return snapshot;
}

function Meter({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(value, 1)) * 100);
  return (
    <div
      className="meter"
      role="progressbar"
      aria-label={`${label}: ${pct}%`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export interface DashboardProps {
  snapshot: DashboardSnapshot;
  onApprove?: (questionId: string) => void;
  onRevoke?: (questionId: string) => void;
  onRefresh?: () => void;
  busy?: boolean;
  error?: string;
}

export function Dashboard({
  snapshot,
  onApprove,
  onRevoke,
  onRefresh,
  busy = false,
  error = "",
}: DashboardProps) {
  const data = validateSnapshot(snapshot);
  const [tab, setTab] = useState<DashboardTab>("today");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const moveTab = (index: number, delta: number) => {
    const next = (index + delta + TABS.length) % TABS.length;
    const entry = TABS[next];
    if (entry) {
      setTab(entry[0]);
      tabRefs.current[next]?.focus();
    }
  };

  return (
    <main className="dashboard-shell">
      <style>{PMAL_STYLES}</style>
      <header className="masthead">
        <div>
          <p className="eyebrow">Treinador local-first</p>
          <h1>PMAL Oficial</h1>
        </div>
        <div className="status-chip" aria-label={`${data.reviews_due} revisões vencidas`}>
          <strong>{data.reviews_due}</strong> revisões vencidas
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="Seções do painel">
        {TABS.map(([id, label], index) => (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-controls={`panel-${id}`}
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") moveTab(index, 1);
              if (event.key === "ArrowLeft") moveTab(index, -1);
              if (event.key === "Home") moveTab(0, 0);
              if (event.key === "End") moveTab(TABS.length - 1, 0);
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {busy && (
        <div className="operation" role="status">
          Processando…
        </div>
      )}

      <section className="panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "today" && (
          <div className="today-grid">
            <article className="hero-card">
              <p className="eyebrow">Ritmo atual</p>
              <strong className="hero-number">{Math.round(data.accuracy * 100)}%</strong>
              <span>de aproveitamento</span>
              {data.attempts_total === 0 && (
                <p className="empty">Nenhuma resposta registrada ainda.</p>
              )}
            </article>
            <article className="metric-card">
              <span>Questões respondidas</span>
              <strong>{data.attempts_total}</strong>
            </article>
            <article className="metric-card">
              <span>Fila de revisão</span>
              <strong>{data.review_total}</strong>
            </article>
            <article className="metric-card">
              <span>Banco validado</span>
              <strong>{data.study_bank}</strong>
            </article>
          </div>
        )}

        {tab === "syllabus" && (
          <article className="wide-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Cobertura</p>
                <h2>Edital oficial</h2>
              </div>
              <strong>
                {data.syllabus.topics_covered}/{data.syllabus.topics_total}
              </strong>
            </div>
            <div
              role="progressbar"
              className="coverage"
              aria-label={`${data.syllabus.topics_covered} de ${data.syllabus.topics_total} tópicos cobertos`}
              aria-valuemin={0}
              aria-valuemax={data.syllabus.topics_total}
              aria-valuenow={data.syllabus.topics_covered}
            >
              <span
                style={{
                  width: `${
                    data.syllabus.topics_total
                      ? (data.syllabus.topics_covered / data.syllabus.topics_total) * 100
                      : 0
                  }%`,
                }}
              />
            </div>
            <ul className="discipline-list">
              {data.discipline_metrics.map((item) => (
                <li key={item.discipline}>
                  <span>{DISCIPLINE_LABELS[item.discipline]}</span>
                  <strong>
                    {item.topics_covered}/{item.topics_total}
                  </strong>
                </li>
              ))}
            </ul>
          </article>
        )}

        {tab === "performance" && (
          <div>
            <div className="discipline-grid">
              {data.discipline_metrics.map((item) => (
                <article key={item.discipline} className="discipline-card">
                  <h2>{DISCIPLINE_LABELS[item.discipline]}</h2>
                  <strong>{Math.round(item.mastery * 100)}% domínio</strong>
                  <Meter value={item.mastery} label={`Domínio em ${DISCIPLINE_LABELS[item.discipline]}`} />
                  <span>
                    {item.correct} acertos em {item.attempts} respostas
                  </span>
                </article>
              ))}
            </div>
            {data.concept_metrics.length > 0 && (
              <article className="wide-card concept-priorities">
                <p className="eyebrow">Revisão semântica</p>
                <h2>Prioridades por conceito</h2>
                <ul className="discipline-list">
                  {data.concept_metrics.slice(0, 12).map((item) => (
                    <li key={item.learning_target_id}>
                      <span>
                        {DISCIPLINE_LABELS[item.discipline]} · {item.concept_key}
                      </span>
                      <strong>
                        {Math.round(item.mastery * 100)}%{item.due ? " · vencida" : ""}
                      </strong>
                    </li>
                  ))}
                </ul>
              </article>
            )}
          </div>
        )}

        {tab === "errors" && (
          <article className="wide-card">
            <p className="eyebrow">Diagnóstico</p>
            <h2>Padrões de erro</h2>
            <p className="confidence-summary">
              Confiança média: {data.confidence.average.toFixed(1)}/3 · erros com alta confiança:{" "}
              {data.confidence.high_confidence_errors}
            </p>
            {data.error_patterns.length === 0 ? (
              <p className="empty">Nenhum padrão de erro registrado.</p>
            ) : (
              <ul className="error-list">
                {data.error_patterns.map((item) => (
                  <li key={item.pattern}>
                    <span>{formatErrorPattern(item.pattern)}</span>
                    <strong>
                      {item.count} {item.count === 1 ? "ocorrência" : "ocorrências"}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </article>
        )}

        {tab === "corpus" && (
          <div className="corpus-grid">
            <article className="wide-card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Evidências</p>
                  <h2>Acervo pesquisável</h2>
                </div>
                <button
                  className="action-button"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onRefresh?.();
                  }}
                >
                  Atualizar acervo agora
                </button>
              </div>
              <ul className="discipline-list">
                <li>
                  <span>Documentos</span>
                  <strong>{data.corpus.documents}</strong>
                </li>
                <li>
                  <span>Páginas rastreadas</span>
                  <strong>{data.corpus.total_pages}</strong>
                </li>
                <li>
                  <span>Recuperadas por OCR</span>
                  <strong>{data.corpus.ocr_pages}</strong>
                </li>
                <li>
                  <span>Em quarentena</span>
                  <strong>{data.corpus.quarantined_pages}</strong>
                </li>
                <li>
                  <span>Fontes desatualizadas</span>
                  <strong>{data.corpus.stale_sources}</strong>
                </li>
                <li>
                  <span>Questões oficiais aplicadas</span>
                  <strong>{data.questions_applied.official}</strong>
                </li>
                <li>
                  <span>Questões inéditas aplicadas</span>
                  <strong>{data.questions_applied.generated}</strong>
                </li>
              </ul>
            </article>

            <article className="wide-card">
              <p className="eyebrow">Seleção humana</p>
              <h2>Candidatas a exemplar</h2>
              {data.exemplar_candidates.length === 0 ? (
                <p className="empty">Nenhuma questão corrigida aguarda aprovação.</p>
              ) : (
                <ul className="exemplar-list">
                  {data.exemplar_candidates.map((item) => (
                    <li key={item.question_id}>
                      <span>{item.statement}</span>
                      <button
                        className="action-button"
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          onApprove?.(item.question_id);
                        }}
                      >
                        Aprovar como modelo
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            <article className="wide-card">
              <p className="eyebrow">Few-shot estrutural</p>
              <h2>Exemplares aprovados: {data.exemplars.approved}</h2>
              <ul className="exemplar-list">
                {data.exemplars.records.map((item) => (
                  <li key={item.question_id}>
                    <span>
                      {DISCIPLINE_LABELS[item.discipline]} · {item.topic_id}
                    </span>
                    <button
                      className="text-button"
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        onRevoke?.(item.question_id);
                      }}
                    >
                      Revogar
                    </button>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        )}
      </section>

      <footer>Dados autoritativos: SQLite local</footer>
    </main>
  );
}

const defaultAppFactory = (): DashboardAppLike =>
  new App({ name: "pmal-dashboard", version: "0.3.1" }, {}, { autoResize: true }) as unknown as DashboardAppLike;

export function HostDashboard({
  appFactory = defaultAppFactory,
}: {
  appFactory?: () => DashboardAppLike;
} = {}) {
  const openai = typeof window !== "undefined" ? (window as WindowWithOpenAI).openai : undefined;
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(() => {
    try {
      return openai?.toolOutput ? validateSnapshot(openai.toolOutput) : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const appRef = useRef<DashboardAppLike | null>(null);

  useEffect(() => {
    let active = true;
    const app = appFactory();
    app.ontoolresult = (result: unknown) => {
      if (!active) return;
      try {
        const parsed = unwrapToolResult(result);
        setSnapshot(validateSnapshot(parsed));
        setError("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Dados inválidos recebidos no painel.");
      }
    };
    app
      .connect()
      .then(() => {
        if (active) {
          appRef.current = app;
        }
      })
      .catch((err) => {
        if (active && !openai?.toolOutput) {
          setError(err instanceof Error ? err.message : "Não foi possível conectar o painel.");
        }
      });
    return () => {
      active = false;
    };
  }, [appFactory]);

  const callTool = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (appRef.current) {
      return unwrapToolResult(await appRef.current.callServerTool({ name, arguments: args }));
    }
    if (openai?.callTool) {
      return unwrapToolResult(await openai.callTool(name, args));
    }
    throw new Error("Ponte de ferramentas indisponível neste cliente.");
  };

  const runAction = async (name: string, args: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await callTool(name, args);
      const refreshed = await callTool("pmal_get_dashboard", {});
      setSnapshot(validateSnapshot(refreshed));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao executar ação no painel.");
    } finally {
      setBusy(false);
    }
  };

  if (!snapshot) {
    return (
      <main className="dashboard-shell">
        <style>{PMAL_STYLES}</style>
        {error ? (
          <p className="error-banner" role="alert">
            {error}
          </p>
        ) : (
          <p className="empty">Aguardando dados validados do painel.</p>
        )}
      </main>
    );
  }

  return (
    <Dashboard
      snapshot={snapshot}
      busy={busy}
      error={error}
      onApprove={(questionId) => {
        void runAction("pmal_set_exemplar", { question_id: questionId, action: "approve" });
      }}
      onRevoke={(questionId) => {
        void runAction("pmal_set_exemplar", { question_id: questionId, action: "revoke" });
      }}
      onRefresh={() => {
        void runAction("pmal_refresh_corpus", {});
      }}
    />
  );
}