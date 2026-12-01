import type { DissectionExchange, GradingResult, PreparedNextItem } from "../shared/types.js";

export interface CorrectionPanelProps {
  grading: GradingResult;
  nextItem: PreparedNextItem | null;
  conversation: DissectionExchange[];
  questionInput: string;
  onQuestionInputChange: (value: string) => void;
  onDissect: () => void;
  onApproveExemplar: () => void;
  onNextQuestion: () => void;
  isBusy: boolean;
  exemplarBusy: boolean;
  exemplarApproved: boolean;
  exemplarStatus: string;
}

export function CorrectionPanel({
  grading,
  nextItem,
  conversation,
  questionInput,
  onQuestionInputChange,
  onDissect,
  onApproveExemplar,
  onNextQuestion,
  isBusy,
  exemplarBusy,
  exemplarApproved,
  exemplarStatus,
}: CorrectionPanelProps) {
  return (
    <>
      <aside className="correction-card" aria-live="polite">
        <p className={grading.correct ? "result correct" : "result wrong"}>
          {grading.correct ? "Resposta correta" : "Resposta incorreta"} · gabarito{" "}
          {grading.expected_answer}
        </p>
        <h2>Fundamento decisivo</h2>
        <p>{grading.rationale}</p>
        <dl>
          <dt>Expressão decisiva</dt>
          <dd>{grading.decisive_expression}</dd>
          <dt>Armadilha</dt>
          <dd>{grading.trap}</dd>
          <dt>Distinção</dt>
          <dd>{grading.distinction}</dd>
          <dt>Fonte</dt>
          <dd>
            {grading.source_label}
            {grading.source_page ? `, p. ${grading.source_page}` : ""}
          </dd>
          <dt>Próxima revisão</dt>
          <dd>{new Date(grading.next_review_at).toLocaleString("pt-BR")}</dd>
        </dl>

        {grading.evidence.length > 0 && (
          <section className="evidence-block" aria-label="Evidências vinculadas">
            <h3>Evidências ({grading.evidence.length})</h3>
            <ul className="evidence-list">
              {grading.evidence.map((ev) => (
                <li key={ev.id} className="evidence-item">
                  <div className="evidence-meta">
                    <span>{ev.source}</span>
                    {ev.page ? <span>· p. {ev.page}</span> : null}
                    <span>· {ev.locator}</span>
                  </div>
                  {ev.url && (
                    <a
                      className="evidence-link"
                      href={ev.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {ev.url}
                    </a>
                  )}
                  <details className="evidence-details">
                    <summary>Ver trecho da evidência</summary>
                    <p>{ev.excerpt}</p>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="correction-actions">
          <button
            className="text-button"
            type="button"
            disabled={isBusy || exemplarBusy || exemplarApproved}
            onClick={onApproveExemplar}
          >
            Aprovar como exemplar
          </button>
          <button
            className="primary"
            type="button"
            onClick={onNextQuestion}
            disabled={!nextItem || isBusy}
          >
            Próxima questão
          </button>
        </div>
        {exemplarStatus && <p role="status">{exemplarStatus}</p>}
      </aside>

      <section className="dissection-card">
        <h2>Dissecar esta questão</h2>
        <p>
          Aprofunde fundamentos, exceções, distinções jurisprudenciais e armadilhas sem sair do
          painel.
        </p>
        <div className="conversation" aria-live="polite">
          {conversation.map((item) => (
            <div key={item.exchange_id}>
              <p className="user-line">{item.user_message}</p>
              <p>{item.assistant_message}</p>
            </div>
          ))}
        </div>
        <label htmlFor="deep-question">Pergunta de aprofundamento</label>
        <textarea
          id="deep-question"
          value={questionInput}
          onChange={(event) => onQuestionInputChange(event.target.value)}
          rows={3}
        />
        <button
          className="primary"
          type="button"
          disabled={isBusy || !questionInput.trim()}
          onClick={onDissect}
        >
          Perguntar ao tutor
        </button>
      </section>
    </>
  );
}