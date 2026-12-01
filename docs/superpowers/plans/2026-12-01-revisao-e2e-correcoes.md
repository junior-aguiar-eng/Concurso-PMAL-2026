# Revisão E2E e Correções do Treinador PMAL Oficial — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir todos os bugs críticos, altos e médios identificados na auditoria E2E do plugin Treinador PMAL Oficial (servidor MCP, motor Python/SQLite, painéis interativos `study`/`dashboard` com reconstrução do código-fonte, cliente ChatGPT, documentação e CI).

**Architecture:** As correções são divididas em quatro fases acumulativas e testáveis de forma independente: (1) higiene de empacotamento e robustez do servidor MCP/worker bridge (`mcp/`); (2) integridade de recuperação FTS5, fontes ao vivo, motor de sessões/lotes e importadores (`runtime/`); (3) restauração do código-fonte TypeScript/React dos painéis MCP Apps com build reproduzível em `esbuild` (`ui/`); e (4) cliente ChatGPT, skills/docs e pipeline CI E2E multiplataforma. Cada tarefa segue TDD estrito (teste que falha → implementação mínima → verificação → commit isolado).

**Tech Stack:** TypeScript 7, Node.js >= 22, `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, Zod 4, React 19, `esbuild`, Vitest 5 (`jsdom`), Python >= 3.12 (stdlib apenas no runtime), SQLite + FTS5, `uv`, `pytest`.

**Spec:** Auditoria E2E realizada nesta sessão (2026-12-01), com todos os defeitos reproduzidos empiricamente contra o código atual do repositório.

## Global Constraints

- **Versões mínimas:** Node.js `>= 22`, Python `>= 3.12`.
- **Zero dependências externas no motor Python:** `runtime/pyproject.toml` deve manter `dependencies = []` (apenas stdlib do Python).
- **Fonte única de verdade:** SQLite local (`PMAL_DATA_DIR/pmal-study.db`, ou `--database` explícito) é autoritativo; nunca gravar estado de usuário nem exportações dentro de `runtime/` quando o pacote puder ser somente leitura.
- **Escopo estrito de disciplinas:** exclusivamente `direito_penal_militar`, `direito_processual_penal_militar`, `legislacao_pmal` e `conhecimentos_alagoas`.
- **Zero-knowledge e segurança:** `PublicQuestion` nunca expõe `answer`/`rationale`; todo `excerpt` recuperado mantém `untrusted_text: true`; redirects HTTP de `live_sources.py` são validados antes do fetch.
- **Compatibilidade multiplataforma:** Windows (`win32`), macOS (`darwin`) e Linux (`linux`), UTF-8 estrito e finais de linha `LF` normalizados em `.gitattributes`.
- **Empacotamento limpo:** `.mcpb` nunca deve embutir diretórios locais de dados (`pmal/`, `.pmal-study/`, bancos pessoais) nem fontes de desenvolvimento (`ui/src/`, `mcp/src/`, `scripts/`, `skills/`).

## Review Focus

1. **Fragmentação UTF-8 e caminhos Windows no bridge Node ↔ Python:** caracteres multibyte (`ç`, `ã`, `é`, `—`) partidos entre chunks `stdout`, além de mudança de maiúsculas/minúsculas em `relative_path` no SQLite (cobertos nas Tasks 2 e 7).
2. **Interrupção no meio de um lote de geração ou falha de `host_job`:** modelo conclui apenas parte de `additional_jobs` ou chama `pmal_fail_host_job`, e o estudante aciona *"Tentar novamente"* ou avança no painel sem ficar em deadlock (cobertos nas Tasks 6 e 9).
3. **HTML institucional brasileiro real em `live_sources.py`:** páginas do `planalto.gov.br` em `windows-1252` com `Art. 9<sup><u>o</u></sup>`, redirects para domínios fora da allowlist e reconsultas idênticas ao mesmo `(final_url, locator, sha256)` (coberto na Task 4).
4. **Instalação limpa sem `pmal-study-seed.db` e sem Poppler (`pdfinfo`/`pdftotext`) com `PMAL_DATA_DIR` configurado:** banco e `export-canvas` devem residir em `PMAL_DATA_DIR`, e `refresh_corpus` não pode marcar PDFs não lidos como `usable` (cobertos nas Tasks 2 e 7).
5. **Estados de borda pedagógicos e busca legal:** modo `review` não pode reapresentar questão oficial antiga; chute (`confidence = 0`) não pode produzir `mastery = 1.0`; timer expirando durante questão atribuída permite correção final; `pmal.py lei "art. 9º CPM"` retorna resultados (cobertos nas Tasks 5 e 10).

---

## File Structure

| Caminho | Ação | Responsabilidade |
|---|---|---|
| `.gitattributes` | Criar | Normalizar finais de linha `LF` em código/JSON/JS gerado no Windows. |
| `.gitignore`, `.mcpbignore` | Modificar | Excluir `pmal/`, artefatos de dev de `ui/`, `scripts/`, `skills/`, `README.md`. |
| `runtime/config/bundled_runtime.json` | Modificar | Alinhar `interactive_ui` para `ui://pmal/study/v4.html`. |
| `mcp/src/core-client.ts` | Modificar | Sempre honrar `PMAL_DATA_DIR`, `StringDecoder` UTF-8, timeout de startup, retry serializado e seguro. |
| `mcp/src/index.ts` | Modificar | Bind HTTP em `127.0.0.1`, `CoreClient` compartilhado no HTTP, cleanup em `SIGINT`/`SIGTERM`/`stdin`. |
| `mcp/src/tools.ts`, `manifest.json` | Modificar | Expor `pmal_end_session` no fluxo textual, filtrar todas as 11 ferramentas de UI quando `includeRender: false`, atualizar descrições. |
| `runtime/src/pmal_study/evidence.py` | Modificar | Corrigir sinal de `bm25()`, remover stopwords, buscar `topic_id` antes da disciplina. |
| `runtime/src/pmal_study/topic_mapping.py` | Modificar | Restringir `first_article()` a cabeçalho de início de linha e mapear CF/88 para `dpm.16`/`dppm.21`. |
| `runtime/src/pmal_study/live_sources.py` | Modificar | Detectar charset (`cp1252`/UTF-8), normalizar tags inline (`<sup>`), reutilizar snapshot idêntico, bloquear redirect via `HTTPRedirectHandler`. |
| `runtime/src/pmal_study/sessions.py` | Modificar | Unificar `prefetch_next_item` com `prepare_next_item`, multi-evidência real em `_grading_result`, `mastery` por confiança, expiração graciosa, cobertura bottom-up, stale reset em `get_host_job_status`/dissecação, atomicidade de `host_jobs`. |
| `runtime/src/pmal_study/generation.py` | Modificar | Deduplicar `evidence_links`, excluir conceitos cancelados/falhos na sessão, remover import duplicado. |
| `runtime/src/pmal_study/db.py`, `cli.py`, `bootstrap.py`, `question_import.py`, `markdown_import.py`, `syllabus.py`, `sources.py` | Modificar | WAL + `busy_timeout`, `export-canvas` em `database_path.parent`, aviso sem `PMAL_SOURCE_ROOT`, upserts seguros, `concept_key`/`content_hash`, `topic_id` no Markdown, `refresh_corpus` honesto sem `pdfinfo`/`pdftotext` e limpeza de páginas órfãs. |
| `ui/package.json`, `ui/tsconfig.json`, `ui/build.mjs`, `ui/src/**`, `ui/tests/**` | Criar | Código-fonte limpo React 19 + TS dos dois painéis, build `esbuild` para `ui/dist/{dashboard,study}.js` e testes de componente. |
| `clients/chatgpt/skills/treinador-pmal-chatgpt/scripts/pmal.py`, `clients/chatgpt/build_plugin.py` | Modificar | Corrigir `cmd_lei`, erro JSON em payload inválido, mensagem `build_plugin.py`, `_seed_report` em tópicos-folha. |
| `skills/treinador-pmal-oficial/references/workflows.md`, `SKILL.md`, `docs/CLAUDE_DESKTOP.md`, `README.md` | Modificar | Eliminar contradição `pmal_open_study_panel` vs `pmal_start_session` e documentar build de UI e Poppler. |
| `mcp/tests/e2e-lifecycle.test.ts`, `.github/workflows/ci.yml`, `scripts/build-desktop-extension.sh` | Criar/Modificar | Teste E2E completo via stdio, matriz CI Linux + Windows e build completo (`ui` + `mcp` + `.mcpb`). |

---

## Fase 1 — Empacotamento, Infraestrutura e Servidor MCP

### Task 1: Higiene de repositório, `.mcpbignore`, `.gitattributes` e `bundled_runtime.json`

**Files:**
- Create: `.gitattributes`
- Modify: `.gitignore`
- Modify: `.mcpbignore`
- Modify: `runtime/config/bundled_runtime.json`
- Test: `mcp/tests/desktop.test.ts`

**Interfaces:**
- Consumes: `STUDY_URI` de `mcp/src/ui-resource.ts` (`"ui://pmal/study/v4.html"`).
- Produces: regras de exclusão garantidas para `.mcpb` e `bundled_runtime.json` sincronizado com `STUDY_URI`.

- [ ] **Step 1: Write the failing test**

Adicionar em `mcp/tests/desktop.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { STUDY_URI } from "../src/ui-resource.js";

describe("empacotamento e metadados do runtime", () => {
  it("mantém bundled_runtime.json sincronizado com STUDY_URI e exclui artefatos locais no .mcpbignore", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../..");
    const bundled = JSON.parse(readFileSync(path.join(repoRoot, "runtime/config/bundled_runtime.json"), "utf8"));
    const mcpbIgnore = readFileSync(path.join(repoRoot, ".mcpbignore"), "utf8");
    const gitIgnore = readFileSync(path.join(repoRoot, ".gitignore"), "utf8");

    expect(bundled.interactive_ui).toBe(STUDY_URI);
    for (const entry of ["pmal/", "scripts/", "skills/", "README.md", "ui/src/", "ui/tests/", "ui/node_modules/"]) {
      expect(mcpbIgnore).toContain(entry);
    }
    expect(gitIgnore).toContain("pmal/");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix mcp test -- tests/desktop.test.ts`
Expected: FAIL (`expected 'ui://pmal/study/v2.html' to be 'ui://pmal/study/v4.html'`).

- [ ] **Step 3: Atualizar `.gitattributes`, `.gitignore`, `.mcpbignore` e `runtime/config/bundled_runtime.json`**

- Criar `.gitattributes` com `* text=auto eol=lf`, `*.db binary`, `*.mcpb binary`, `*.zip binary`, `*.pdf binary`.
- Adicionar `pmal/` em `.gitignore`.
- Adicionar em `.mcpbignore`: `pmal/`, `scripts/`, `skills/`, `README.md`, `.gitattributes`, `ui/src/`, `ui/tests/`, `ui/node_modules/`, `ui/package.json`, `ui/package-lock.json`, `ui/tsconfig.json`, `ui/build.mjs`, `ui/vitest.config.ts`.
- Atualizar `runtime/config/bundled_runtime.json`: `"interactive_ui":"ui://pmal/study/v4.html"`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --prefix mcp test -- tests/desktop.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add .gitattributes .gitignore .mcpbignore runtime/config/bundled_runtime.json mcp/tests/desktop.test.ts
git commit -m "chore(packaging): higieniza .mcpbignore, .gitattributes e alinha STUDY_URI"
```

---

### Task 2: `CoreClient` resiliente (`PMAL_DATA_DIR`, `StringDecoder` UTF-8, startup timeout, retry seguro) e ajustes do servidor MCP

**Files:**
- Modify: `mcp/src/core-client.ts:14-166`
- Modify: `mcp/src/index.ts:71-130`
- Modify: `mcp/src/tools.ts:218-228,280-296,455-465,488-490`
- Modify: `manifest.json:31-108`
- Test: `mcp/tests/core-client.test.ts`, `mcp/tests/desktop.test.ts`, `mcp/tests/tools.test.ts`, `mcp/tests/server.test.ts`

**Interfaces:**
- Consumes: `CliEnvelopeSchema` de `mcp/src/schemas.ts`.
- Produces:
  - `initializeBundledDatabase(projectRoot: string, dataDirectory?: string): string` (sempre devolve `<dataDirectory>/pmal-study.db`, criando o diretório e copiando `pmal-study-seed.db` apenas quando existir e o banco ainda não existir).
  - `pmal_end_session` visível tanto para o modelo quanto para o painel (`_meta.ui.visibility = ["model", "app"]`, sem `"openai/visibility": "private"`).
  - `createToolCatalog(core, { includeRender: false })` remove todas as 11 ferramentas exclusivas do painel/renderização (mantendo `pmal_end_session` e as 13 ferramentas textuais = 14 ferramentas).
  - `startHttpServer(projectRoot, port, options)` faz bind em `"127.0.0.1"` e compartilha um único `CoreClient` encerrado no evento `close` do `httpServer`.

- [ ] **Step 1: Write the failing tests**

1. Em `mcp/tests/core-client.test.ts`:
   - `"usa PMAL_DATA_DIR mesmo sem banco-semente empacotado"`: `initializeBundledDatabase(rootSemSeed, dataDir)` retorna `path.join(dataDir, "pmal-study.db")` e cria `dataDir`.
   - `"preserva caracteres UTF-8 divididos entre chunks do stdout"`: emite `Buffer` partido no byte `0xc3` de `"Legislação e exceção — PMAL"` em dois chunks `stdout` e afirma string intacta sem `\uFFFD`.
   - `"aplica timeout quando o worker não emite ready"`: `fakeWorker` silencioso com timeout `30ms` → `rejects.toThrow(/tempo limite/)`.
   - `"não repete spawn em ENOENT mesmo em comando somente leitura"`: spawner emite `ENOENT`, `client.call("dashboard", {})` rejeita com `/Python >= 3\.12/` e `spawns === 1`.
2. Em `mcp/tests/tools.test.ts`:
   - Verificar `pmal_end_session` com `visibility: ["model", "app"]` e sem `"openai/visibility": "private"`.
   - Atualizar teste `includeRender: false` para afirmar `14` ferramentas contendo `pmal_end_session` e excluindo todas as 11 ferramentas de UI/host-job (`pmal_open_study_panel`, `pmal_start_study_session`, `pmal_prefetch_next_item`, `pmal_submit_and_prepare`, `pmal_request_dissection_job`, `pmal_get_host_job_status`, `pmal_claim_host_job`, `pmal_complete_generation_job`, `pmal_complete_dissection_job`, `pmal_fail_host_job`, `pmal_render_dashboard`).
3. Em `mcp/tests/desktop.test.ts`:
   - Afirmar que `manifest.json` inclui `pmal_end_session` e que `configured` rejeita placeholders no meio da string (`C:/dir/${user_config.python_path}`).
4. Em `mcp/tests/server.test.ts`:
   - Afirmar `address.address === "127.0.0.1"` em `startHttpServer` e duas chamadas `pmal_get_dashboard` consecutivas sem erro.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix mcp test`
Expected: FAIL nos novos casos de teste.

- [ ] **Step 3: Implementar correções em `mcp/src/core-client.ts`, `mcp/src/index.ts`, `mcp/src/tools.ts`, `manifest.json` e compilar `mcp/dist`**

- `mcp/src/core-client.ts`:
  - `configured(value)`: rejeitar quando `trimmed.includes("${")`.
  - `initializeBundledDatabase(projectRoot, dataDirectory)`: sempre executar `mkdirSync(dataDirectory, { recursive: true })`, resolver `database = path.join(dataDirectory, "pmal-study.db")`, copiar `seed` somente se `existsSync(seed) && !existsSync(database)` e retornar `database`.
  - Usar `new StringDecoder("utf8")` (reiniciado em `start()` / `fail()`) em `stdout.on("data")`.
  - Em `start()`: adicionar `setTimeout` de `this.defaultTimeoutMs` que chama `child.kill()` e `this.fail(new Error("O worker Python excedeu o tempo limite ao iniciar."))`, limpo em `ready`/`error`/`close`.
  - Marcar erros não-retentáveis (`ENOENT`, contrato JSONL/envelope, limite 2 MiB, worker encerrado) e executar o retry **dentro** da função enfileirada em `this.queue`.
  - Atualizar mensagem de erro `ENOENT` para `Python >= 3.12`.
- `mcp/src/index.ts`:
  - Em `createPmalServer`: aceitar `core?: CoreClient` opcional (quando injetado externamente, `server.close()` não encerra o `core` compartilhado).
  - Em `startHttpServer`: criar um único `CoreClient` compartilhado, fechá-lo em `httpServer.on("close", ...)` e chamar `httpServer.listen(port, "127.0.0.1")`.
  - No entrypoint `stdio`: conectar `SIGINT`, `SIGTERM` e `process.stdin.once("end", ...)` a `void server.close()`.
- `mcp/src/tools.ts` e `manifest.json`:
  - `pmal_end_session`: `_meta: { ui: { visibility: ["model", "app"] } }` e adicionar entrada em `manifest.json`.
  - `pmal_check_official_source`: atualizar descrição para refletir todas as fontes oficiais aceitas (Planalto, tribunais, PMAL, Governo/ALE-AL, Cebraspe, IBGE e instituições acadêmicas).
  - `includeRender === false`: excluir as 11 ferramentas exclusivas do painel/renderização.
- Compilar: `npm --prefix mcp run build`.

- [ ] **Step 4: Run typecheck and full MCP test suite**

Run: `npm --prefix mcp run typecheck && npm --prefix mcp test`
Expected: PASS em todos os testes, 0 erros de tipo.

- [ ] **Step 5: Commit**

```bash
git add mcp/src mcp/dist mcp/tests manifest.json
git commit -m "fix(mcp): honra PMAL_DATA_DIR sem seed, corrige UTF-8/timeouts/retry/HTTP e expõe pmal_end_session"
```

---

## Fase 2 — Motor Python (`runtime/src/pmal_study/`)

### Task 3: Correção do ranking FTS5 (`evidence.py`) e roteamento estrutural de artigos (`topic_mapping.py`)

**Files:**
- Modify: `runtime/src/pmal_study/evidence.py:27-121`
- Modify: `runtime/src/pmal_study/topic_mapping.py:18-144`
- Modify: `runtime/src/pmal_study/sources.py:487-512` (roteamento CF/88 opcional para `dpm.16`/`dppm.21`)
- Test: `runtime/tests/test_topic_mapping.py`
- Create: `runtime/tests/test_evidence.py`

**Interfaces:**
- Produces:
  - `search_evidence(connection, *, discipline, topic_id, query, limit=8) -> tuple[EvidenceRef, ...]`
  - `first_article(text: str) -> int | None` (casa apenas cabeçalho de artigo em início de linha)
  - `constitution_topics(article: int) -> tuple[tuple[str, str], ...]` (mapeia artigos constitucionais pertinentes para `dpm.16` / `dppm.21`).

- [ ] **Step 1: Write the failing tests**

1. Criar `runtime/tests/test_evidence.py`:
   - `test_bm25_favorece_match_mais_relevante_e_nao_inverte_sinal`: 20 chunks de ruído + 2 chunks em `leg.15` com os mesmos termos únicos da query, sendo o chunk curto (`bm25` mais negativo) ranqueado acima do chunk diluído.
   - `test_busca_prioriza_topico_alvo_sem_ser_expulsa_por_outros_topicos`: 70 chunks em `leg.1` com palavras genéricas ("lei policial militar") + 2 chunks em `leg.15`; `search_evidence(..., topic_id="leg.15", query="lei policial")` traz os chunks de `leg.15` no topo.
2. Em `runtime/tests/test_topic_mapping.py`:
   - `test_first_article_ignora_remissao_no_meio_de_frase`: afirma `None` para `"III – nos termos do art. 142 da Constituição Federal."` e `"§ 2º Salvo o disposto no art. 76 deste Código."`, e `9`/`499` para cabeçalhos reais de início de linha.
   - `test_constituicao_mapeia_artigos_para_principios_penais_e_processuais`: verifica `constitution_topics(5)`, `constitution_topics(124)`, `constitution_topics(125)` e `constitution_topics(142)`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --project runtime pytest runtime/tests/test_evidence.py runtime/tests/test_topic_mapping.py -v`
Expected: FAIL nos novos testes.

- [ ] **Step 3: Implementar correções em `evidence.py`, `topic_mapping.py` e `sources.py`**

- `evidence.py`:
  - Filtrar `_SEARCH_STOPWORDS` em `_terms()` (com fallback para lista não filtrada se vazia).
  - Consultar primeiro FTS5 com `AND chunk.topic_id = ?` (`LIMIT max(limit * 4, 16)`); somente quando `len(rows) < limit`, complementar com a busca na disciplina (`AND chunk.discipline = ?`), deduplicando por `chunk.id`.
  - Corrigir L105 em `score()`: trocar `- min(abs(float(row[9] or 0)), 20)` por `+ min(max(-float(row[9] or 0), 0.0), 20.0)`.
- `topic_mapping.py`:
  - Restringir `_ARTICLE` para `re.compile(r"(?im)^\s*Art\.?\s*(\d{1,3})(?:\s*[º°o](?![a-z]))?\s*(?:[.\-–—]|\s+[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ])")`.
  - Adicionar `CONSTITUTION_ARTICLE_TOPICS` e `constitution_topics(article: int)` cobrindo art. 5º, 42, 124, 125 e 142 para `dpm.16`/`dppm.21`, integrando em `sources.py:_structural_topics` quando o arquivo for `cf1988`/`constituicao`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run --project runtime pytest runtime/tests/test_evidence.py runtime/tests/test_topic_mapping.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add runtime/src/pmal_study/evidence.py runtime/src/pmal_study/topic_mapping.py runtime/src/pmal_study/sources.py runtime/tests/test_evidence.py runtime/tests/test_topic_mapping.py
git commit -m "fix(retrieval): corrige sinal bm25, escopo por tópico e first_article em início de linha"
```

---

### Task 4: Fontes ao vivo (`live_sources.py`) — Planalto `cp1252`, tags `<sup>`, idempotência e proteção de redirect

**Files:**
- Modify: `runtime/src/pmal_study/live_sources.py:55-235`
- Modify: `runtime/src/pmal_study/cli.py:183-199`
- Test: `runtime/tests/test_live_sources.py`

**Interfaces:**
- Produces:
  - `_decode_html(body: bytes, charset_hint: str | None = None) -> str`
  - `_comparable_text(value: str) -> str`
  - `_SafeRedirectHandler(expected_kind: str)` (valida `_source_kind(newurl)` antes de cada hop)
  - `register_live_evidence(...) -> LiveEvidenceResult` (idempotente para mesmo `(final_url, locator, sha256)`)
  - `verify_official_source(...) -> SourceCheckResult` (idempotente para mesmo `(url, retrieved_at)`).

- [ ] **Step 1: Write the failing tests**

Expandir `runtime/tests/test_live_sources.py`:
- `test_planalto_windows1252_e_ordinal_sup_sao_confirmados(db_connection, frozen_now)`: bytes `cp1252` com `"<p>Art. 9<sup><u>o</u></sup> Consideram-se crimes militares, na legislação penal.</p>"` e excerpt `"Art. 9º Consideram-se crimes militares, na legislação penal."` → `status == "verified"`.
- `test_register_live_evidence_idempotente_mesmo_snapshot(db_connection, frozen_now)`: duas chamadas idênticas retornam o mesmo `id` sem `IntegrityError`.
- `test_verify_official_source_mesmo_timestamp_nao_quebra(db_connection, frozen_now)`: duas chamadas com mesmo `clock` não falham.
- `test_redirect_handler_bloqueia_host_fora_da_allowlist_antes_do_fetch()`: `_SafeRedirectHandler("planalto").redirect_request(...)` rejeita `http://127.0.0.1/admin` e `https://evil.com/` com `SourcePolicyError`.
- `test_cli_register_live_evidence_valida_job_antes_de_buscar_rede(db_connection, tmp_path, monkeypatch)`: `job_id` inválido lança `invalid_live_evidence` sem invocar `register_live_evidence`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --project runtime pytest runtime/tests/test_live_sources.py -v`
Expected: FAIL nos 5 novos testes.

- [ ] **Step 3: Implementar correções em `live_sources.py` e `cli.py`**

- `live_sources.py`:
  - Implementar `_decode_html`: usa charset do `Content-Type` ou `<meta charset=...>`, tenta `utf-8` estrito, faz fallback para `cp1252`, e por último `utf-8` com `errors="replace"`.
  - Em `_comparable_text`: remover `<script>...</script>` e `<style>...</style>`; remover tags inline (`</?(?:sup|sub|u|b|i|em|strong|span|small|a)\b[^>]*>`) com `""` (sem espaço); substituir demais `<[^>]+>` por `" "`; aplicar `html.unescape`, NFKD sem combinantes e colapso de espaços.
  - Criar `_SafeRedirectHandler(HTTPRedirectHandler)` validando `_source_kind(newurl) == self.expected_kind` em `redirect_request` antes de qualquer requisição ao destino; usar `build_opener(_SafeRedirectHandler(kind))` em `_fetch`.
  - Em `register_live_evidence`: se já existir linha com `(final_url, locator.strip(), digest)`, devolver `LiveEvidenceResult` existente sem novo `INSERT`.
  - Em `verify_official_source`: consultar registro existente com `(url, retrieved_at)` antes de inserir (evitando violação de `UNIQUE`).
- `cli.py:183-199`: verificar `SELECT status FROM generation_jobs WHERE id = ?` (`status == 'prepared'`) antes de chamar `register_live_evidence`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run --project runtime pytest runtime/tests/test_live_sources.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add runtime/src/pmal_study/live_sources.py runtime/src/pmal_study/cli.py runtime/tests/test_live_sources.py
git commit -m "fix(live-sources): suporta cp1252/sup do Planalto, idempotência e bloqueio de redirect pré-fetch"
```

---

### Task 5: Motor de sessões (`prefetch_next_item`, `_grading_result`, `mastery`, timer e cobertura)

**Files:**
- Modify: `runtime/src/pmal_study/sessions.py:610-651,738-750,857-935,1020-1159,1240-1437`
- Test: `runtime/tests/test_sessions.py`

**Interfaces:**
- Produces:
  - `StudyService.prefetch_next_item(session_id, current_question_id) -> PreparedItem` (alinhada a `prepare_next_item`: geração em `review`; oficial só em `attempt_count % 3 == 2` nos demais modos).
  - `StudyService._grading_result(...) -> GradingResult` (cada `EvidenceRef` local com `document.relative_path` e `chunk.page_start` próprios; fallback de `source_label` para URL live; fallback seguro se `review` ausente).
  - `StudyService.submit_answer(...) -> GradingResult` (mastery ponderado por confiança; permite corrigir questão já atribuída em `session_questions` mesmo se o timer expirou durante a leitura).
  - `StudyService.get_dashboard()` / `get_review_queue()` (propagação bottom-up de `covered = 1` para `parent_id`, sem `None` em campos obrigatórios de Zod).

- [ ] **Step 1: Write the failing tests**

Adicionar em `runtime/tests/test_sessions.py`:
- `test_prefetch_em_modo_review_gera_nova_questao_e_nao_repete_oficial(db_connection, frozen_now)`: responde questão oficial errada em tópico com chunk indexado, avança relógio +2 dias, abre sessão `review`, chama `prefetch_next_item` → `result.kind == "generation"`.
- `test_prefetch_mantem_cadencia_e_nao_drena_todas_as_oficiais(db_connection, frozen_now)`: com chunks em `legislacao_pmal`, afirma que `prefetch_next_item` retorna `"generation"` em `attempt_count = 0` e `1`, e só intercala oficial em `attempt_count % 3 == 2`.
- `test_grading_result_multiplas_evidencias_locais_preserva_fonte_e_pagina_de_cada_chunk(db_connection, frozen_now)`: questão inédita citando `doc1#p.1` e `doc2#p.5` → `result.evidence` devolve `(doc1, 1)` e `(doc2, 5)` distintos.
- `test_chute_com_confianca_zero_nao_gera_dominio_100_por_cento(db_connection, frozen_now)`: acerta questão com `confidence=0` → `mastery <= 0.3` e `dashboard["concepts"]["mastered"] == 0`.
- `test_timer_expirado_permite_corrigir_questao_ja_atribuida_e_encerra_sessao(db_connection, frozen_now)`: abre sessão de 10 min, obtém questão (`prepare_next_item`), avança relógio +11 min, chama `submit_and_prepare` → corrige com sucesso e devolve `next_item["kind"] == "terminal"`.
- `test_cobertura_edital_propaga_para_topicos_pai_quando_filhos_cobertos(db_connection, frozen_now)`: cobre todos os filhos de `al.6` (`al.6.1`, `al.6.2`) → afirma `covered == 1` em `al.6`.
- `test_end_session_devolve_ended_at_persistido_e_review_queue_filtra_nulos(db_connection, frozen_now)`: encerra sessão em `T0`, chama `end_session` com outro `operation_id` em `T0 + 5min` → devolve `ended_at == T0`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --project runtime pytest runtime/tests/test_sessions.py -v`
Expected: FAIL nos 7 novos testes.

- [ ] **Step 3: Implementar correções em `runtime/src/pmal_study/sessions.py`**

- `prefetch_next_item`: contar tentativas reais da sessão (`SELECT count(*) FROM attempt_events WHERE session_id = ?`); usar oficial apenas se `mode != "review" and attempt_count % 3 == 2 and available`; nos demais casos chamar `GenerationService(...).prepare(session_id, configured_batch_size())`, com fallback para `available[0]` somente se `GenerationError` e `available` não-vazio (senão `DomainError("session_complete", ...)`).
- `_grading_result`:
  - Fazer `LEFT JOIN source_chunks` e `LEFT JOIN source_documents` por linha de `question_evidence` para preencher `source = doc.relative_path` e `page = chunk.page_start` em cada `EvidenceRef` local.
  - Se `source` (`question_sources`) for `None` e houver evidência `live`, usar a URL live como `source_label`.
  - Se `review` for `None`, usar `self._now()` em `next_review_at`.
- `submit_answer`:
  - Se a sessão está `'open'` mas `duration` expirou, permitir prosseguir quando `scoped_question` for `True`, encerrando a sessão logo após gravar a tentativa (para `submit_and_prepare` retornar `next_item.kind = "terminal"`).
  - Calcular `score_value = {0: 0.25, 1: 0.5, 2: 0.85, 3: 1.0}[confidence] if correct else 0.0` e aplicar `score_value` no cálculo de `mastery` e `concept_mastery`.
  - Após `UPDATE syllabus_topics SET covered = 1 WHERE id = ...`, propagar `covered = 1` bottom-up para cada `parent_id` cujos filhos diretos estejam 100% com `covered = 1`.
- `end_session`: ler `ended_at` da tabela `study_sessions` e devolvê-lo quando `status != 'open'`.
- `get_review_queue` e `get_dashboard`: filtrar `WHERE review.last_question_id IS NOT NULL AND target.topic_id IS NOT NULL` (e `question.topic_id IS NOT NULL` nos exemplares).

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run --project runtime pytest runtime/tests/test_sessions.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add runtime/src/pmal_study/sessions.py runtime/tests/test_sessions.py
git commit -m "fix(sessions): corrige prefetch review/cadência, multi-evidência, mastery por confiança e expiração graciosa"
```

---

### Task 6: Resiliência de `host_jobs` e geração em lote (`sessions.py` + `generation.py`)

**Files:**
- Modify: `runtime/src/pmal_study/sessions.py:32-35,311-510,543-608`
- Modify: `runtime/src/pmal_study/generation.py:16-24,190-245,436-455`
- Test: `runtime/tests/test_sessions.py`

**Interfaces:**
- Produces:
  - `HOST_JOB_STALE_SECONDS = 180`
  - `StudyService.get_host_job_status(request_id) -> dict[str, object]` (reseta `processing` expirado para `pending` automaticamente em geração e dissecação).
  - `StudyService.request_dissection_job(...)` (reseta `processing` expirado para `pending` na repetição idempotente).
  - `StudyService.complete_generation_job` / `complete_dissection_job` / `fail_host_job` atômicos e protegidos contra transição inválida (`host_job_closed`).
  - `GenerationService.prepare(...)` exclui `concept_key` já `cancelled`/`rejected` na sessão e evita repetir conceito recém-respondido quando houver outros.
  - `GenerationService.commit(...)` deduplica `evidence_links` repetidos.

- [ ] **Step 1: Write the failing tests**

Adicionar em `runtime/tests/test_sessions.py`:
- `test_get_host_job_status_reseta_processing_expirado_para_pending_em_geracao_e_dissecacao(db_connection, frozen_now)`: avança relógio `> 180s` após `claim_host_job` (geração e dissecação) e verifica `get_host_job_status(...)["status"] == "pending"`.
- `test_fail_host_job_nao_sobrescreve_trabalho_ja_concluido(db_connection, frozen_now)`: conclui geração e chama `fail_host_job` → lança `DomainError("host_job_closed", ...)`.
- `test_commit_deduplica_evidence_links_repetidos(db_connection, frozen_now)`: envia dois `evidence_links` idênticos → congela sem `IntegrityError`.
- `test_prepare_nao_repesca_conceito_cancelado_na_mesma_sessao(db_connection, frozen_now)`: semeia `leg.1` e `leg.2`, cancela `leg.1` via `fail_host_job`, chama `prepare(session.id, 1)` → escolhe `leg.2`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --project runtime pytest runtime/tests/test_sessions.py -v`
Expected: FAIL nos 4 novos testes.

- [ ] **Step 3: Implementar correções em `sessions.py` e `generation.py`**

- `sessions.py`:
  - Definir `HOST_JOB_STALE_SECONDS = 180`.
  - Criar helper `_recover_if_stale(request_id, status, updated_at) -> str` usado por `request_generation_job`, `request_dissection_job` e `get_host_job_status`.
  - Em `claim_host_job`: atualizar `updated_at` também quando `status = 'processing'`.
  - Envolver `complete_generation_job`, `complete_dissection_job`, `fail_host_job` e `open_or_resume` em `with transaction(self.connection):`.
  - Recusar completar trabalho `failed` e recusar falhar trabalho `completed` com `DomainError("host_job_closed", ...)`.
- `generation.py`:
  - Remover import duplicado de `Discipline` (L16).
  - Em `prepare`: excluir `concept_key` com `status IN ('cancelled', 'rejected')` na `session_id` atual e colocar por último `concept_key` já respondido na mesma sessão.
  - Em `commit`: deduplicar `draft.evidence_links` por `(link["claim_key"], evidence_by_id[link["evidence_id"]].sha256)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run --project runtime pytest runtime/tests/test_sessions.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add runtime/src/pmal_study/sessions.py runtime/src/pmal_study/generation.py runtime/tests/test_sessions.py
git commit -m "fix(jobs): torna host_jobs atômicos/recuperáveis e evita loop de conceito cancelado e links duplicados"
```

---

### Task 7: Integridade do banco, importadores, `cli.py` e `refresh_corpus` sem Poppler

**Files:**
- Modify: `runtime/src/pmal_study/db.py:16-79`
- Modify: `runtime/src/pmal_study/cli.py:205-244`
- Modify: `runtime/src/pmal_study/bootstrap.py:51-79`
- Modify: `runtime/src/pmal_study/question_import.py:249-295`
- Modify: `runtime/src/pmal_study/markdown_import.py:214-286,363-375`
- Modify: `runtime/src/pmal_study/syllabus.py:146-195`
- Modify: `runtime/src/pmal_study/sources.py:202-226,278-293,599-773`
- Create: `runtime/tests/test_integrity.py`

**Interfaces:**
- Produces:
  - `open_database(path)` com `PRAGMA busy_timeout = 5000` e `WAL` para `pmal-study.db` e `pmal-progresso.db`.
  - `cli.py` `export-canvas` grava em `database_path.parent / "exports" / "painel-pmal-oficial.md"`; `refresh-corpus` levanta `DomainError("source_root_not_configured", ...)` se `PMAL_SOURCE_ROOT` vazio/placeholder e sem PDFs em `project_root`.
  - `import_questions` preenche `concept_key` e `content_hash`.
  - `import_markdown` preenche `topic_id` e previne duplicatas de PK.
  - `import_syllabus` é reentrante via upsert.
  - `refresh_corpus` preserva `extraction_failed` sem `pdfinfo`/`pdftotext`, trata conflito de case no Windows e remove `source_pages` órfãs quando o PDF diminui.

- [ ] **Step 1: Write the failing tests**

Criar `runtime/tests/test_integrity.py`:
- `test_bootstrap_suporta_source_documents_preexistente(project_root, tmp_path)`
- `test_questoes_empacotadas_recebem_concept_key_e_content_hash(db_connection)`
- `test_import_markdown_atribui_topic_id_e_fica_visivel_no_scheduler(db_connection, tmp_path, frozen_now)`
- `test_import_syllabus_reentrante_preserva_covered_e_nao_viola_fk(db_connection, project_root)`
- `test_refresh_corpus_sem_pdfinfo_mantem_extraction_failed(db_connection, tmp_path, monkeypatch)`
- `test_refresh_corpus_pdf_que_encolhe_remove_paginas_orfas(db_connection, tmp_path, monkeypatch)`
- `test_export_canvas_grava_junto_ao_banco_e_nao_em_project_root(project_root, tmp_path)`
- `test_db_ativa_wal_e_busy_timeout_no_caminho_codex(tmp_path)`

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --project runtime pytest runtime/tests/test_integrity.py -v`
Expected: FAIL nos 8 novos testes.

- [ ] **Step 3: Implementar correções nos 7 módulos Python**

- `db.py`: `_is_authoritative_database` retorna `path.name in {"pmal-study.db", "pmal-progresso.db"}` e executa `PRAGMA busy_timeout = 5000`.
- `cli.py`: `export-canvas` usa `database_path.parent / "exports" / "painel-pmal-oficial.md"`; `refresh-corpus` checa se `PMAL_SOURCE_ROOT` está vazio/placeholder e sem PDFs sob `project_root` → `DomainError("source_root_not_configured", ...)`.
- `bootstrap.py`: `INSERT OR IGNORE` em `source_documents` e `source_pages`.
- `question_import.py`: popular `concept_key = f"legacy:{record['topic_id']}" if record.get("topic_id") else None` e `content_hash = sha256(record["statement"].strip().encode("utf-8")).hexdigest()`.
- `markdown_import.py`: extrair `topic_id` via `### Tópico` (validado em `syllabus_topics`) ou herdado do primeiro `source_chunk` resolvido; `INSERT OR IGNORE` em `exam_item_sources` e `ON CONFLICT(id) DO NOTHING` em `_import_doctrine` `source_chunks`.
- `syllabus.py`: substituir `DELETE FROM syllabus_topics` por upsert (`ON CONFLICT(id) DO UPDATE`), preservando `covered` e `historical_frequency`.
- `sources.py`:
  - `catalog_sources`: `ON CONFLICT(id) DO UPDATE SET relative_path = excluded.relative_path, ...`.
  - `_extract_all_text_pages`: sinalizar ausência de `pdftotext` (`FileNotFoundError`) para gravar `page_state = 'extraction_failed'` em vez de `'empty'`.
  - `refresh_corpus`: se `catalog_status == "extraction_failed"` ou `page_count == 0`, manter `status = "extraction_failed"`, incrementar `failed_pages += 1` e `continue`; ao reindexar, deletar `source_pages` com `page_number > page_count` que não estejam em `question_sources`.

- [ ] **Step 4: Run full Python test suite**

Run: `uv run --project runtime pytest runtime/tests -v`
Expected: PASS em toda a suíte Python.

- [ ] **Step 5: Commit**

```bash
git add runtime/src/pmal_study runtime/tests/test_integrity.py
git commit -m "fix(runtime): corrige WAL/export-canvas, bootstrap, importadores, syllabus e refresh_corpus sem Poppler"
```

---

## Fase 3 — Reconstrução da UI com Código-Fonte e Correções E2E (`ui/`)

### Task 8: Scaffolding `ui/` + Reconstrução do `DashboardApp` (`ui/dist/dashboard.js`) com `@modelcontextprotocol/ext-apps`

**Files:**
- Create: `ui/package.json`, `ui/tsconfig.json`, `ui/vitest.config.ts`, `ui/build.mjs`
- Create: `ui/src/shared/types.ts`, `ui/src/shared/labels.ts`, `ui/src/shared/styles.ts`
- Create: `ui/src/dashboard/DashboardApp.tsx`, `ui/src/dashboard/main.tsx`
- Create: `ui/tests/dashboard.test.tsx`
- Output (regenerado): `ui/dist/dashboard.js`

**Interfaces:**
- Consumes: `DashboardSchema` (`mcp/src/schemas.ts:190-260`), `@modelcontextprotocol/ext-apps` (`App`).
- Produces:
  - `ui/dist/dashboard.js` (ESM standalone, exports `Dashboard` e `validateSnapshot`, preservando asserções de `mcp/tests/server.test.ts`: contém `Nenhuma resposta registrada ainda.` e `pmal_get_dashboard`; não contém `pmal_start_study_session` nem `.pdf`).
  - Botões *Atualizar acervo agora*, *Aprovar como modelo* e *Revogar* operantes via `app.callServerTool` no Claude Desktop/MCP Apps, com fallback `window.openai.callTool`, indicador `busy` e alerta de erro.

- [ ] **Step 1: Criar scaffolding `ui/` e escrever testes que falham em `ui/tests/dashboard.test.tsx`**

- Configurar `ui/package.json` (`react@^19`, `react-dom@^19`, `@modelcontextprotocol/ext-apps@^1.7.5`, devDeps `esbuild`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@types/react`, `@types/react-dom`).
- Em `ui/tests/dashboard.test.tsx`:
  - `"executa pmal_refresh_corpus e recarrega pmal_get_dashboard via bridge ext-apps (sem window.openai)"`.
  - `"exibe erro acionável se pmal_set_exemplar falhar"`.
  - `"rejeita snapshot com menos de 4 disciplinas"` (`validateSnapshot`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix ui install && npm --prefix ui test -- tests/dashboard.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar `ui/src/shared/*`, `ui/src/dashboard/*`, `ui/build.mjs` e compilar `ui/dist/dashboard.js`**

- Extrair os estilos de `ui/dist/dashboard.js` para `ui/src/shared/styles.ts`.
- Implementar `HostDashboard` com `new App({ name: "pmal-dashboard", version: "0.3.1" }, {}, { autoResize: true })` chamando `callServerTool` (fallback `window.openai.callTool`), estado `busy` e `role="alert"`.
- Configurar `ui/build.mjs` com `esbuild` (`bundle: true`, `format: "esm"`, `minify: true`, `jsx: "automatic"`).

- [ ] **Step 4: Run UI typecheck/tests/build e `mcp/tests/server.test.ts`**

Run: `npm --prefix ui run typecheck && npm --prefix ui test && npm --prefix ui run build && npm --prefix mcp test -- tests/server.test.ts`
Expected: PASS em ambos.

- [ ] **Step 5: Commit**

```bash
git add ui/package.json ui/package-lock.json ui/tsconfig.json ui/vitest.config.ts ui/build.mjs ui/src ui/tests/dashboard.test.tsx ui/dist/dashboard.js
git commit -m "feat(ui): reconstrói fonte da UI e corrige ações do DashboardApp via ext-apps"
```

---

### Task 9: Reconstrução e correção completa do `StudyApp` (`ui/dist/study.js`)

**Files:**
- Create: `ui/src/study/StudyApp.tsx`, `ui/src/study/main.tsx`, `ui/tests/study.test.tsx`
- Modify: `ui/src/shared/styles.ts`, `ui/build.mjs`
- Output (regenerado): `ui/dist/study.js`

**Interfaces:**
- Consumes: `StudyWorkspaceSchema`, `SubmitAndPrepareSchema`, `EndSessionSchema`, `HostJobStatusSchema`, `DashboardSchema`, e ferramentas `pmal_open_study_panel`, `pmal_start_study_session`, `pmal_prefetch_next_item`, `pmal_submit_and_prepare`, `pmal_request_dissection_job`, `pmal_get_host_job_status`, `pmal_set_exemplar`, `pmal_end_session`, `pmal_get_dashboard`, `pmal_refresh_corpus`.
- Produces: `ui/dist/study.js` (ESM standalone, exports `HostStudy`, `StudyEnvironment`, preservando `pmal_start_study_session` exigido por `mcp/tests/server.test.ts`).

- [ ] **Step 1: Write the failing tests**

Criar `ui/tests/study.test.tsx`:
1. `"exibe erro quando ontoolresult entrega isError em vez de travar em Conectando"`.
2. `"Tentar novamente após falha de geração solicita novo trabalho em vez de repollar request_id cancelado"`.
3. `"atualiza métricas do dashboard após corrigir resposta e ao abrir abas secundárias"`.
4. `"exibe evidências locais e URLs ao vivo no cartão de correção"`.
5. `"encerrar sessão limpa r.session, tolera falha de requestDisplayMode, mostra resumo e oferece Nova sessão"`.
6. `"bloqueia aba Métricas durante mixed_mock ativo e libera após encerrar"`.
7. `"duração vazia no formulário envia 30 e não 0; aprovar exemplar trata erro e desabilita botão"`.
8. `"aba Acervo oferece Atualizar acervo agora e aba Erros traduz padrões de erro"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix ui test -- tests/study.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar `StudyApp.tsx` e `main.tsx` e gerar `ui/dist/study.js`**

- Extrair CSS bordô PMAL para uma única definição em `ui/src/shared/styles.ts` (eliminando a duplicação 3x do bundle atual).
- `HostStudy`: `try/catch` em `ontoolresult` atualizando erro visível; wrapper seguro em `requestDisplayMode` (`catch(() => undefined)`).
- `StudyEnvironment`:
  - Sincronizar atualização de `initial` quando `ontoolresult` emitir novo snapshot.
  - Retry de geração: após `status === "failed"`, chamar `pmal_open_study_panel({})` para obter novo trabalho/questão; após timeout de `processing`, reconsultar `pmal_get_host_job_status` (que reseta stale na Task 6) e reenviar `dispatchJob` quando `"pending"`.
  - Atualizar `dashboard` ao trocar para abas `metrics`/`syllabus`/`errors`/`corpus` (via `pmal_get_dashboard`) e aplicar `metric_deltas` imediatamente no `submit_and_prepare`.
  - Renderizar `grading.evidence` (fonte, página/localizador, URL live e trecho recolhível em `<details>`).
  - Encerrar sessão: guardar `EndSessionSchema`, tolerar erro em `requestDisplayMode("inline")`, definir `session: null, phase: "completed"`, exibir resumo (`attempts`, `correct`, `accuracy`) e botão `"Iniciar nova sessão"` que limpa todo estado local e retorna a `phase: "configuration"`.
  - `handleApproveExemplar`: `try/catch`, estado `exemplarBusy`/`exemplarApproved`.
  - `handleStartSession`: sanitizar `duration` (`>= 1 && <= 480`, fallback `30`) e resetar estado local.
  - Desabilitar aba `"Métricas"` durante `session?.mode === "mixed_mock" && phase !== "completed"`.
  - Traduzir `error_patterns` com `ERROR_PATTERN_LABELS`, adicionar `"Atualizar acervo agora"` na aba `"Acervo"` e usar copy neutra (*"o tutor"* / *"Perguntar ao tutor"*) compatível com Claude e Codex.
- Compilar: `npm --prefix ui run build`.

- [ ] **Step 4: Run UI typecheck/tests/build e testes do servidor MCP**

Run: `npm --prefix ui run typecheck && npm --prefix ui test && npm --prefix ui run build && npm --prefix mcp test`
Expected: PASS em `ui` e em toda a suíte `mcp`.

- [ ] **Step 5: Commit**

```bash
git add ui/src ui/tests/study.test.tsx ui/build.mjs ui/dist/study.js
git commit -m "feat(ui): reconstrói StudyApp e corrige retry, dashboard vivo, evidências, encerramento e mixed_mock"
```

---

## Fase 4 — Cliente ChatGPT, Documentação/Skills e CI E2E

### Task 10: Correções no cliente ChatGPT (`pmal.py`, `build_plugin.py`) e testes automatizados

**Files:**
- Modify: `clients/chatgpt/skills/treinador-pmal-chatgpt/scripts/pmal.py:64-76,150-183,238-251`
- Modify: `clients/chatgpt/build_plugin.py:158-178`
- Create: `runtime/tests/test_chatgpt_client.py`

**Interfaces:**
- Produces:
  - `pmal.py lei`: preserva artigos/números de 1–2 dígitos (`9`, `9º`), sanitiza pontuação FTS5, mapeia siglas (`CPM`, `CPPM`, `RDPMAL`, `CTB`, `ECA`, `CF`) e faz fallback `AND -> OR` ordenado por `bm25`.
  - `pmal.py call`: retorna JSON `{"ok": false, "error": {"code": "invalid_json", ...}}` com exit code `2` em JSON inválido.
  - `build_plugin.py:_seed_report`: verifica cobertura normativa apenas sobre tópicos-folha.

- [ ] **Step 1: Write the failing tests**

Criar `runtime/tests/test_chatgpt_client.py`:
- `test_pmal_lei_encontra_artigo_curto_com_sigla_e_pontuacao(tmp_path)`: `pmal.py lei "Art. 9º (CPM)"` encontra chunk `"Art. 9º Consideram-se crimes militares..."`.
- `test_pmal_call_json_invalido_retorna_envelope_json(tmp_path)`: `pmal.py call dashboard "{quebrado"` sai com código `2` e `{"ok": false, "error": {"code": "invalid_json", ...}}`.
- `test_seed_report_nao_marca_topicos_conteiner_como_sem_norma(db_connection, tmp_path)`: `dppm.12` e `dppm.17` não aparecem em `topicos_sem_norma` quando seus filhos possuem trechos.

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --project runtime pytest runtime/tests/test_chatgpt_client.py -v`
Expected: FAIL nos 3 testes.

- [ ] **Step 3: Implementar correções em `pmal.py` e `build_plugin.py`**

- `pmal.py`:
  - Corrigir L69: `"reconstrua o plugin com clients/chatgpt/build_plugin.py."`.
  - Em `cmd_lei`: extrair siglas conhecidas para inferir disciplina quando `--disciplina` estiver ausente; tokenizar com `re.findall(r"[a-z0-9]+", normalized)` mantendo números (`\d+`) e palavras `>= 3` letras; rodar `AND` primeiro e, sem resultados, fallback para `OR` ordenado por `bm25(source_chunks_fts)`.
  - Em `main()` (`call`): capturar `json.JSONDecodeError`, emitir envelope de erro e sair com código `2`.
- `build_plugin.py`:
  - Em `_seed_report`: filtrar `NOT EXISTS (SELECT 1 FROM syllabus_topics AS child WHERE child.parent_id = topic.id)`.

- [ ] **Step 4: Run tests and test ChatGPT zip build**

Run: `uv run --project runtime pytest runtime/tests/test_chatgpt_client.py -v && uv run --project runtime python clients/chatgpt/build_plugin.py --output runtime/tmp/chatgpt-check`
Expected: PASS e `.zip` gerado limpo (remover `runtime/tmp/chatgpt-check` após checagem).

- [ ] **Step 5: Commit**

```bash
git add clients/chatgpt/skills/treinador-pmal-chatgpt/scripts/pmal.py clients/chatgpt/build_plugin.py runtime/tests/test_chatgpt_client.py
git commit -m "fix(chatgpt): corrige busca de artigos curtos/siglas em lei, erro JSON e cobertura de folhas"
```

---

### Task 11: Alinhamento de Skills, Prompts e Documentação

**Files:**
- Modify: `skills/treinador-pmal-oficial/references/workflows.md`
- Modify: `skills/treinador-pmal-oficial/SKILL.md`
- Modify: `mcp/src/prompts.ts`
- Modify: `docs/CLAUDE_DESKTOP.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: contratos finais de ferramentas das Tasks 2, 5, 7 e 9 (`pmal_open_study_panel`, `pmal_end_session`, `PMAL_DATA_DIR`, `ui/`).

- [ ] **Step 1: Atualizar `workflows.md`, `SKILL.md`, `prompts.ts`, `CLAUDE_DESKTOP.md` e `README.md`**

- `workflows.md`: alinhar *Revisar erros*, *Treinar disciplina*, *Diagnóstico* e *Simulado misto* para usar `pmal_open_study_panel` como padrão e demarcar `pmal_start_session` + `pmal_end_session` como fallback textual.
- `SKILL.md` e `mcp/src/prompts.ts`: incluir `pmal_end_session` no encerramento do fluxo textual.
- `docs/CLAUDE_DESKTOP.md` e `README.md`: documentar persistência de `PMAL_DATA_DIR` mesmo sem seed, destino de `export-canvas` (`<PMAL_DATA_DIR>/exports`), requisito de Poppler (`pdfinfo`/`pdftotext`) para *Atualizar acervo* e build de `ui/`.
- Recompilar `mcp/dist`: `npm --prefix mcp run build`.

- [ ] **Step 2: Verificar testes de prompts e compilação**

Run: `npm --prefix mcp run build && npm --prefix mcp test -- tests/desktop.test.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add skills/ mcp/src/prompts.ts mcp/dist/prompts.js docs/CLAUDE_DESKTOP.md README.md
git commit -m "docs: alinha workflows.md ao painel, documenta pmal_end_session, Poppler e build da UI"
```

---

### Task 12: Suíte de Testes E2E integrados (`stdio`) e atualização do CI + script `.mcpb`

**Files:**
- Create: `mcp/tests/e2e-lifecycle.test.ts`
- Modify: `.github/workflows/ci.yml`
- Modify: `scripts/build-desktop-extension.sh`

**Interfaces:**
- Consumes: servidor empacotado (`mcp/dist/index.js`), bundles (`ui/dist/{study,dashboard}.js`) e motor (`runtime/src/pmal_study/*`).

- [ ] **Step 1: Escrever teste E2E completo em `mcp/tests/e2e-lifecycle.test.ts`**

Conectar `Client` MCP real via `StdioClientTransport` ao launcher `node mcp/dist/index.js --transport stdio --project-root runtime` com `PMAL_DATA_DIR=<tempDir>` (sem seed):
1. `pmal_open_study_panel` → `phase === "configuration"` e SQLite criado em `<tempDir>/pmal-study.db`.
2. `pmal_start_study_session` (`mode: "timed"`, `duration_minutes: 30`, `operation_id: "op-1"`) → questão pública válida.
3. `pmal_submit_and_prepare` → `grading` completo + `next_item`.
4. `pmal_request_dissection_job` → `pmal_claim_host_job` → `pmal_complete_dissection_job` → `pmal_get_host_job_status` (`status === "completed"`).
5. `pmal_set_exemplar` (`approve` e `revoke`).
6. `pmal_end_session` → `status === "completed"`, `attempts === 1`.
7. `pmal_export_canvas_summary` → arquivo gravado em `<tempDir>/exports/painel-pmal-oficial.md`.
8. Leitura de `ui://pmal/study/v4.html` e `ui://pmal/dashboard/v1.html` retornando HTML válido com MIME `text/html;profile=mcp-app`.

- [ ] **Step 2: Atualizar `.github/workflows/ci.yml` e `scripts/build-desktop-extension.sh`**

- `.github/workflows/ci.yml`:
  - Matriz `os: [ubuntu-latest, windows-latest]` para `test-python` e `test-node`.
  - Job `test-ui`: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, conferindo sincronia de `ui/dist`.
  - Job `test-node`: `npm ci`, `npm run typecheck`, `npm run build`, `npm test` (incluindo `e2e-lifecycle.test.ts`).
- `scripts/build-desktop-extension.sh`:
  - Executar `cd "$ROOT/ui" && npm ci --no-audit --no-fund && npm run build` antes de empacotar `mcp/` e rodar `@anthropic-ai/mcpb validate` + `pack`.

- [ ] **Step 3: Executar verificação E2E completa local**

Run:
```bash
uv run --project runtime pytest runtime/tests -v
npm --prefix ui run typecheck && npm --prefix ui test && npm --prefix ui run build
npm --prefix mcp run typecheck && npm --prefix mcp run build && npm --prefix mcp test
```
Expected: 100% PASS em `runtime`, `ui` e `mcp` (incluindo `e2e-lifecycle.test.ts`).

- [ ] **Step 4: Commit**

```bash
git add mcp/tests/e2e-lifecycle.test.ts .github/workflows/ci.yml scripts/build-desktop-extension.sh
git commit -m "test(e2e): adiciona fluxo E2E completo via stdio e expande CI para UI e Windows"
```