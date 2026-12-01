export const PMAL_STYLES = `:root {
  color-scheme: light dark;
  font-family: var(--font-sans, Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
  --surface: var(--color-background-primary, #ffffff);
  --surface-subtle: var(--color-background-secondary, #f7f6f4);
  --surface-hover: var(--color-background-tertiary, #efece8);
  --text: var(--color-text-primary, #1c1917);
  --muted: var(--color-text-secondary, #6b6560);
  --border: var(--color-border-secondary, #e7e3de);
  --border-strong: var(--color-border-primary, #cfc9c2);
  --brand: #7a1f2b;
  --brand-strong: #5e1721;
  --brand-soft: #f7ecee;
  --brand-ink: #ffffff;
  --accent: #7a1f2b;
  --danger: #b42318;
  --danger-bg: #fdf0ee;
  --success: #0f7a4a;
  --success-bg: #eaf7f0;
  --warning: #9a5b00;
  --warning-bg: #fff6e5;
  --radius: 14px;
  --radius-sm: 10px;
  --shadow: 0 1px 2px rgb(28 25 23 / .05), 0 4px 16px rgb(28 25 23 / .05);
  color: var(--text);
}
* { box-sizing: border-box; }
body { margin: 0; background: transparent; color: var(--text); }
button, input, select, textarea { font: inherit; }
button { color: inherit; }
h1, h2, p { margin-top: 0; }
h1 { margin-bottom: 0; font-size: clamp(1.4rem, 3vw, 1.8rem); line-height: 1.15; letter-spacing: -.025em; font-weight: 700; }
h2 { margin-bottom: 8px; font-size: 1.02rem; line-height: 1.35; font-weight: 650; letter-spacing: -.01em; }
p { line-height: 1.55; }

/* Moldura */
.dashboard-shell, .study-shell { position: relative; min-height: 360px; padding: 22px 24px 24px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); border-top: 4px solid var(--brand); }
.study-shell { min-height: 520px; }
.masthead, .study-header, .section-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.eyebrow { margin: 0 0 6px; color: var(--brand); font-size: .7rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.status-chip { padding: 6px 12px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface-subtle); color: var(--muted); font-size: .78rem; white-space: nowrap; }
.status-chip strong { color: var(--text); }

/* Abas */
.tabs { display: flex; gap: 6px; margin: 18px 0 20px; padding: 4px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface-subtle); overflow-x: auto; width: fit-content; max-width: 100%; }
.tabs button { min-width: max-content; padding: 7px 16px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); cursor: pointer; font-size: .84rem; font-weight: 600; }
.tabs button:hover:not(:disabled) { color: var(--text); }
.tabs button[aria-selected="true"], .tabs button[aria-current="page"] { background: var(--surface); color: var(--brand); box-shadow: var(--shadow); }
.tabs button:disabled { opacity: .45; cursor: not-allowed; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }

/* Painel de desempenho (dashboard) */
.panel { min-height: 230px; }
.today-grid { display: grid; grid-template-columns: 1.5fr repeat(3, 1fr); gap: 12px; }
.hero-card, .metric-card, .wide-card, .discipline-card, .question-card, .correction-card, .dissection-card, .config-card, .secondary-card, .summary-grid article { border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); }
.hero-card { grid-row: span 2; padding: 22px; display: flex; flex-direction: column; justify-content: center; background: var(--brand); color: var(--brand-ink); border-color: var(--brand); }
.hero-card .eyebrow, .hero-card span, .hero-card .empty { color: rgb(255 255 255 / .86); }
.hero-number { font-size: 3rem; line-height: 1; letter-spacing: -.04em; font-weight: 700; }
.metric-card { min-height: 112px; padding: 16px; display: flex; flex-direction: column; justify-content: space-between; gap: 16px; background: var(--surface-subtle); box-shadow: none; }
.metric-card span, .discipline-card span, .empty { color: var(--muted); font-size: .82rem; }
.metric-card strong { font-size: 1.7rem; font-weight: 650; }
.empty { margin: 14px 0 0; }
.wide-card { padding: 20px; }
.section-heading { align-items: flex-end; }
.section-heading h2 { margin: 0; font-size: 1.2rem; }
.coverage, .meter { overflow: hidden; background: var(--surface-hover); border-radius: 999px; }
.coverage { height: 8px; margin: 18px 0; }
.meter { height: 6px; margin: 14px 0 10px; }
.coverage span, .meter span { display: block; height: 100%; background: var(--brand); border-radius: inherit; }
.discipline-list, .error-list, .exemplar-list { list-style: none; padding: 0; margin: 0; }
.discipline-list li, .error-list li, .exemplar-list li { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 11px 0; border-top: 1px solid var(--border); }
.discipline-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
.discipline-card { padding: 17px; }
.discipline-card strong { color: var(--text); font-size: .9rem; }
.corpus-grid { display: grid; gap: 12px; }
.concept-priorities { margin-top: 10px; }
.exemplar-list span { max-width: 72ch; }

/* Botões */
.action-button, .primary, .text-button { border-radius: var(--radius-sm); cursor: pointer; font-weight: 650; }
.action-button, .primary { padding: 11px 18px; border: 1px solid var(--brand); background: var(--brand); color: var(--brand-ink); box-shadow: 0 1px 2px rgb(122 31 43 / .25); }
.action-button:hover:not(:disabled), .primary:hover:not(:disabled) { background: var(--brand-strong); border-color: var(--brand-strong); }
.text-button { padding: 9px 13px; border: 1px solid var(--border-strong); background: var(--surface); color: var(--text); }
.text-button:hover:not(:disabled) { background: var(--surface-subtle); }
.action-button:disabled, .primary:disabled, .text-button:disabled { opacity: .45; cursor: not-allowed; box-shadow: none; }
footer { margin-top: 14px; color: var(--muted); font-size: .72rem; text-align: right; }

/* Palco de estudo */
.study-stage { min-height: 380px; }
.study-grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(300px, .85fr); gap: 16px; align-items: start; }
.question-card, .correction-card, .dissection-card, .config-card, .secondary-card, .summary-grid article { padding: 24px; }
.hint { margin: -2px 0 18px; color: var(--muted); font-size: .88rem; }

/* Configuração da sessão */
.config-card { max-width: 760px; margin: 0 auto; }
.config-card h2 { font-size: 1.15rem; }
.config-card > label { display: block; margin-bottom: 16px; color: var(--text); font-size: .84rem; font-weight: 650; }
.config-card select, .config-card input[type="number"], .dissection-card textarea { display: block; width: 100%; margin-top: 7px; padding: 11px 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); font-weight: 450; }
.config-card select:hover, .config-card input[type="number"]:hover { border-color: var(--muted); }
.config-card input[type="number"] { max-width: 160px; }
.config-card fieldset { margin: 4px 0 22px; padding: 0; border: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.config-card legend { grid-column: 1 / -1; margin-bottom: 8px; padding: 0; color: var(--text); font-size: .84rem; font-weight: 650; }
.config-card fieldset label { display: flex; align-items: center; gap: 12px; min-height: 58px; margin: 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-subtle); color: var(--text); font-size: .9rem; font-weight: 550; line-height: 1.25; cursor: pointer; }
.config-card fieldset label:hover { border-color: var(--border-strong); background: var(--surface-hover); }
.config-card fieldset label:has(input:checked) { border-color: var(--brand); background: var(--brand-soft); color: var(--brand); }
.config-card input[type="checkbox"] { width: 18px; height: 18px; margin: 0; flex: none; accent-color: var(--brand); cursor: pointer; }
.config-card .primary { width: 100%; padding: 13px 18px; font-size: .98rem; }

/* Questão */
.question-card { min-height: 330px; }
.question-meta { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 16px; font-size: .72rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
.question-meta span:first-child { padding: 4px 10px; border-radius: 999px; background: var(--brand-soft); color: var(--brand); }
.question-meta span:last-child { color: var(--muted); }
.question-card h2 { color: var(--muted); font-size: .8rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.statement { margin: 6px 0 26px; padding: 18px 20px; max-width: 72ch; border-left: 4px solid var(--brand); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; background: var(--surface-subtle); font-size: 1.1rem; line-height: 1.7; }
.answer-buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.answer-buttons button { padding: 16px; border: 2px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); font-size: 1rem; font-weight: 700; cursor: pointer; }
.answer-buttons button:first-child:hover { border-color: var(--success); color: var(--success); }
.answer-buttons button:last-child:hover { border-color: var(--danger); color: var(--danger); }
.answer-buttons button:first-child[aria-pressed="true"] { border-color: var(--success); background: var(--success); color: #fff; }
.answer-buttons button:last-child[aria-pressed="true"] { border-color: var(--danger); background: var(--danger); color: #fff; }
.confidence { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 20px 0; border: 0; padding: 0; }
.confidence legend { width: 100%; margin-bottom: 8px; padding: 0; color: var(--text); font-size: .84rem; font-weight: 650; }
.confidence label { position: relative; display: flex; align-items: center; justify-content: center; gap: 7px; padding: 11px 6px; white-space: nowrap; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-subtle); font-size: .84rem; font-weight: 600; cursor: pointer; text-align: center; }
.confidence label:hover { border-color: var(--border-strong); }
.confidence input[type="radio"] { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.confidence label:focus-within { outline: 2px solid var(--brand); outline-offset: 2px; }
.confidence label:has(input:checked) { border-color: var(--brand); background: var(--brand-soft); color: var(--brand); }
.question-card > .primary { width: 100%; }

/* Correção e evidências */
.correction-card { border-top: 4px solid var(--border-strong); }
.correction-card:has(.result.correct) { border-top-color: var(--success); }
.correction-card:has(.result.wrong) { border-top-color: var(--danger); }
.result { margin-bottom: 16px; padding: 11px 13px; border-radius: var(--radius-sm); font-size: .92rem; font-weight: 700; }
.result.correct { background: var(--success-bg); color: var(--success); }
.result.wrong { background: var(--danger-bg); color: var(--danger); }
.correction-card > p:not(.result) { font-size: .95rem; }
.correction-card dl { display: grid; grid-template-columns: 1fr; gap: 0; margin: 16px 0 0; }
.correction-card dt { margin-top: 12px; color: var(--muted); font-size: .72rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.correction-card dd { margin: 3px 0 0; font-size: .9rem; line-height: 1.5; }
.correction-card dd:nth-of-type(2) { padding: 8px 10px; border-radius: var(--radius-sm); background: var(--warning-bg); color: var(--warning); }
.evidence-block { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border); }
.evidence-block h3 { margin: 0 0 8px; color: var(--muted); font-size: .72rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.evidence-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.evidence-item { padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-subtle); font-size: .84rem; }
.evidence-meta { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; font-weight: 600; }
.evidence-link { color: var(--brand); word-break: break-all; }
.evidence-details { margin-top: 6px; }
.evidence-details summary { cursor: pointer; color: var(--muted); font-size: .78rem; font-weight: 600; }
.evidence-details p { margin: 6px 0 0; font-size: .82rem; color: var(--text); }
.correction-actions { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin-top: 20px; }
.correction-actions button { flex: 1 1 auto; white-space: nowrap; }

/* Dissecação */
.dissection-card { grid-column: 1 / -1; }
.dissection-card > label { display: block; margin-top: 8px; font-size: .84rem; font-weight: 650; }
.dissection-card textarea { margin-bottom: 12px; resize: vertical; }
.conversation > div { margin: 12px 0; padding: 14px 16px; border-left: 3px solid var(--brand); background: var(--surface-subtle); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; }
.conversation p { margin-bottom: 6px; }
.user-line { font-weight: 650; color: var(--brand); }

/* Estados, resumo e abas secundárias */
.operation { position: absolute; top: 18px; left: 50%; transform: translateX(-50%); z-index: 2; padding: 7px 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--muted); font-size: .76rem; box-shadow: var(--shadow); }
.error-banner { margin-bottom: 14px; padding: 11px 13px; border: 1px solid color-mix(in srgb, var(--danger) 30%, var(--border)); border-radius: var(--radius-sm); background: var(--danger-bg); color: var(--danger); }
.summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 14px 0 18px; }
.summary-grid article { display: flex; flex-direction: column; gap: 4px; background: var(--surface-subtle); box-shadow: none; }
.summary-grid article:first-child { background: var(--brand); border-color: var(--brand); color: var(--brand-ink); }
.summary-grid strong { font-size: 2.2rem; font-weight: 700; letter-spacing: -.03em; }
.summary-grid span { font-size: .84rem; opacity: .85; }
.secondary-card h2 { font-size: 1.1rem; margin-bottom: 12px; }
.secondary-card p { display: flex; justify-content: space-between; gap: 12px; margin: 0; border-top: 1px solid var(--border); padding: 12px 0; }
.secondary-card p strong { color: var(--brand); }

@media (max-width: 720px) { .today-grid { grid-template-columns: repeat(2, 1fr); } .hero-card { grid-column: 1 / -1; grid-row: auto; } .study-grid, .summary-grid { grid-template-columns: 1fr; } }
@media (max-width: 480px) { .dashboard-shell, .study-shell { padding: 14px; } .masthead, .study-header, .section-heading { align-items: flex-start; flex-direction: column; } .discipline-grid, .today-grid, .config-card fieldset { grid-template-columns: 1fr; } .confidence { grid-template-columns: repeat(2, 1fr); } .status-chip { white-space: normal; } }
@media (prefers-reduced-motion: no-preference) { button, label, .coverage span, .meter span { transition: background-color .15s ease, color .15s ease, border-color .15s ease, box-shadow .15s ease; } }
@media (prefers-color-scheme: dark) {
  :root { --surface: var(--color-background-primary, #1b1918); --surface-subtle: var(--color-background-secondary, #242120); --surface-hover: var(--color-background-tertiary, #2e2a28); --text: var(--color-text-primary, #f3f0ed); --muted: var(--color-text-secondary, #a8a19b); --border: var(--color-border-secondary, #36312e); --border-strong: var(--color-border-primary, #4a4441); --brand: #c9566a; --brand-strong: #b24458; --brand-soft: #3a1d23; --brand-ink: #ffffff; --accent: #c9566a; --danger: #ff8f86; --danger-bg: #3a1d1b; --success: #6fd3a3; --success-bg: #143226; --warning: #f3c170; --warning-bg: #3a2c12; --shadow: none; }
  .answer-buttons button:first-child[aria-pressed="true"], .answer-buttons button:last-child[aria-pressed="true"] { color: #111; }
}
`;