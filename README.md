# Treinador PMAL Oficial (Concurso PMAL 2026)

Tutor adaptativo orientado por evidências para o concurso de Oficial da Polícia Militar de Alagoas (PMAL 2026): questões Cebraspe oficiais e inéditas geradas a partir do acervo, ambiente de estudo interativo e revisão espaçada. Funciona no Codex e no Claude Desktop.

---

## 🎯 Disciplinas Foco

- **Direito Penal Militar**
- **Direito Processual Penal Militar**
- **Legislação PMAL**
- **Conhecimentos de Alagoas**

---

## 🏗️ Estrutura do Projeto

- **`.codex-plugin/`**: Metadados do plugin para integração com o agente.
- **`mcp/`**: Servidor MCP (`@pmal-oficial/mcp-server`) com ferramentas para gestão de sessões, tentativas, painel interativo e fontes oficiais.
- **`runtime/`**:
  - `src/pmal_study/`: Motor em Python (SQLite, agendador de revisões espaçadas, sessões adaptativas, importador de questões Cebraspe, relatórios).
  - `corpus/questions/reviewed/`: Questões estruturadas em JSONL (bancas Cebraspe / Soldado / Oficial PMAL).
  - `corpus/pmal-study-seed.db`: acervo indexado local (**não versionado**).
  - `config/`: Edital verticalizado e mapeamento programático (`syllabus_official.json`).
- **`skills/`**: Habilidades do agente (`treinador-pmal-oficial`), fluxos de treino e regras de condução pedagógica.
- **`ui/`**: Código-fonte React/TypeScript (`ui/src/`) e bundles compilados (`ui/dist/study.js` e `ui/dist/dashboard.js`) do ambiente de estudo interativo e painel de desempenho.
- **`clients/chatgpt/`**: Empacotador e skill offline para uso no ChatGPT.

---

## 🚀 Como Executar

### Pré-requisitos
- Node.js >= 22
- Python >= 3.12 (ou `uv`)
- Opcional, para indexação local de PDFs (“Atualizar acervo”): **Poppler** (`pdfinfo` e `pdftotext`) no `PATH`

### Build local (UI + MCP)
```bash
npm --prefix ui ci && npm --prefix ui run build
npm --prefix mcp ci && npm --prefix mcp run build
```

### Persistência de dados e exportações
- O banco SQLite autoritativo é sempre mantido em `<PMAL_DATA_DIR>/pmal-study.db` (mesmo sem banco-semente; se houver `pmal-study-seed.db`, ele é copiado na primeira execução).
- Exportações Markdown para Canvas (`pmal_export_canvas_summary`) são gravadas em `<PMAL_DATA_DIR>/exports/painel-pmal-oficial.md`, nunca dentro da pasta `runtime/`.

### Claude Desktop
Instale a extensão `.mcpb` gerada por `./scripts/build-desktop-extension.sh` ou configure manualmente. Veja [docs/CLAUDE_DESKTOP.md](docs/CLAUDE_DESKTOP.md).

### Configuração do MCP
O servidor MCP expõe as ferramentas `pmal_*`:
- Ambiente interativo: `pmal_open_study_panel` e ferramentas de trabalho do painel (`pmal_claim_host_job`, `pmal_complete_*`, `pmal_fail_host_job`)
- Fluxo textual: `pmal_start_session`, `pmal_next_question`, `pmal_commit_generated_question`, `pmal_submit_answer`, `pmal_end_session`
- Acervo e fontes oficiais: `pmal_search_evidence`, `pmal_register_live_evidence`, `pmal_check_official_source`, `pmal_refresh_corpus`
- Relatórios e painel de estudos: `pmal_get_dashboard`, `pmal_get_review_queue`, `pmal_export_canvas_summary`, `pmal_render_dashboard`