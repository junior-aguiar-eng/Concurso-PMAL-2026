# Treinador PMAL Oficial

Treino Cebraspe, questões inéditas fundamentadas no acervo, correção e revisão
espaçada para Oficial da PMAL. Restrito a Direito Penal Militar, Direito
Processual Penal Militar, Legislação PMAL e Conhecimentos de Alagoas.

Motor Python/SQLite sem dependências de produção. Codex e Claude Desktop usam
MCP e painel interativo; o [plugin ChatGPT](clients/chatgpt/README.md) executa o
motor diretamente e funciona com as fontes embutidas, sem consultas externas.

## Versões e requisitos

- Motor, MCP, UI, Codex e Claude Desktop: **0.5.0**. Plugin ChatGPT: **1.2.1**.
- Node.js **22+**; Python **3.12+** ou `uv`.
- MCP SDK **2.4**, adaptador Node **2.1.2**, MCP Apps **2.0.4**, Zod **4.6.7**.
- Opcional, apenas para indexar PDFs locais adicionais (“Atualizar acervo”): **Poppler** (`pdfinfo` e `pdftotext`) no `PATH`.
- O acervo oficial curado contém 4.133 trechos normativos e fontes sobre Alagoas,
  coletadas em **30/09/2026**. A atualização do software não certifica alterações
  legislativas posteriores. Notas de conflito e recortes excluídos permanecem
  em `runtime/corpus/offline/`.

## Estrutura do projeto

- `.codex-plugin/`: metadados do plugin para o Codex.
- `mcp/`: servidor MCP (`@pmal-oficial/mcp-server`) com ferramentas `pmal_*`, transporte `stdio` e HTTP loopback (`127.0.0.1`).
- `ui/`: código-fonte React 19 / TypeScript (`ui/src/`) e bundles compilados via `esbuild` (`ui/dist/study.js` e `ui/dist/dashboard.js`).
- `runtime/`: motor Python/SQLite (`src/pmal_study/`), edital verticalizado (`config/`), questões revisadas (`corpus/questions/reviewed/`) e acervo oficial curado (`corpus/offline/`).
- `skills/`: habilidade e fluxos de condução (`treinador-pmal-oficial`).
- `clients/chatgpt/`: empacotador e skill offline para uso no ChatGPT.

## Desenvolvimento e validação

```sh
npm ci --prefix ui
npm ci --prefix mcp
uv sync --project runtime --locked
uv run --project runtime --locked pytest runtime/tests -v
npm run typecheck --prefix ui && npm test --prefix ui && npm run build --prefix ui
npm run typecheck --prefix mcp && npm run build --prefix mcp && npm test --prefix mcp
npm audit --prefix mcp
```

Os lockfiles fixam a resolução de dependências. O grupo opcional `pdf` fornece
`pypdf` para quem quiser indexar PDFs adicionais no empacotador ChatGPT; não é necessário para estudar.

## Persistência de dados e exportações

- O banco SQLite autoritativo é sempre mantido em `<PMAL_DATA_DIR>/pmal-study.db` (mesmo sem banco-semente; se houver `pmal-study-seed.db`, ele é copiado na primeira execução).
- Exportações Markdown para Canvas (`pmal_export_canvas_summary`) são gravadas em `<PMAL_DATA_DIR>/exports/painel-pmal-oficial.md`, nunca dentro de `runtime/`.

## Pacotes

```sh
python scripts/build_desktop_extension.py
python clients/chatgpt/build_plugin.py
python scripts/verify_packages.py --chatgpt clients/chatgpt/dist/treinador-pmal-chatgpt-1.2.1.zip --desktop dist/treinador-pmal-oficial-0.5.0.mcpb
```

O primeiro comando compila `ui/` e `mcp/` (requer dependências de desenvolvimento instaladas).
A extensão sai em `dist/`; o ZIP ChatGPT em `clients/chatgpt/dist/`. Ambos são
montados em staging temporário, com acervo oficial e sem histórico pessoal.
Para fontes públicas adicionais, os builders aceitam `--seed BANCO`; filtram
uma cópia consistente, preservando o banco original.

Instalação e configuração: [Claude Desktop](docs/CLAUDE_DESKTOP.md). O plugin
Codex usa `.codex-plugin/plugin.json` e o launcher portátil `.mcp.json`.
HTTP é opcional, escuta apenas em `127.0.0.1` e rejeita Host/Origin externos.

## Ferramentas MCP (`pmal_*`)

- Ambiente interativo: `pmal_open_study_panel` e trabalhos do painel (`pmal_claim_host_job`, `pmal_complete_*`, `pmal_fail_host_job`).
- Fluxo textual: `pmal_start_session`, `pmal_next_question`, `pmal_commit_generated_question`, `pmal_submit_answer`, `pmal_end_session`.
- Acervo e fontes oficiais: `pmal_search_evidence`, `pmal_register_live_evidence`, `pmal_check_official_source`, `pmal_refresh_corpus`.
- Relatórios e painel: `pmal_get_dashboard`, `pmal_get_review_queue`, `pmal_export_canvas_summary`, `pmal_render_dashboard`.

Histórico técnico: [atualização de 30/11/2026](docs/ATUALIZACAO-2026-11-30.md) e [plano de revisão E2E](docs/superpowers/plans/2026-12-01-revisao-e2e-correcoes.md).