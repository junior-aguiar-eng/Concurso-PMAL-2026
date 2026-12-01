import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, describe, expect, it } from "vitest";

import { DASHBOARD_URI, STUDY_URI } from "../src/ui-resource.js";

describe("ciclo de vida E2E integrado via stdio", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.reverse()) {
      await cleanup();
    }
    cleanups.length = 0;
  });

  it("executa sessão completa do painel (incluindo geração, dissecação, exemplar, encerramento, exportação e UI)", async () => {
    const repoRoot = path.resolve(import.meta.dirname, "../..");
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "pmal-e2e-"));
    cleanups.push(async () => {
      await rm(tempDir, { recursive: true, force: true });
    });

    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value === undefined) continue;
      if (key === "PMAL_DATABASE" || key === "PMAL_SOURCE_ROOT") continue;
      env[key] = value;
    }
    env.PMAL_DATA_DIR = tempDir;

    const client = new Client({ name: "pmal-e2e-lifecycle", version: "0.1.0" });
    cleanups.push(async () => {
      await client.close();
    });

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        path.join(repoRoot, "mcp/dist/index.js"),
        "--transport",
        "stdio",
        "--project-root",
        path.join(repoRoot, "runtime"),
      ],
      cwd: repoRoot,
      env,
      stderr: "pipe",
    });

    await client.connect(transport);

    // 1. Abrir painel em banco limpo em PMAL_DATA_DIR (com acervo curado embutido)
    const opened = await client.callTool({ name: "pmal_open_study_panel", arguments: {} });
    expect(opened.isError).not.toBe(true);
    const openedData = opened.structuredContent as { phase: string; session: unknown };
    expect(openedData.phase).toBe("configuration");
    expect(openedData.session).toBeNull();
    expect(existsSync(path.join(tempDir, "pmal-study.db"))).toBe(true);

    // 2. Iniciar sessão cronometrada no painel
    const started = await client.callTool({
      name: "pmal_start_study_session",
      arguments: { mode: "timed", duration_minutes: 30, operation_id: "op-e2e-1" },
    });
    expect(started.isError).not.toBe(true);
    const startedData = started.structuredContent as {
      phase: string;
      session: { session_id: string };
      question: ({ id: string; statement: string; discipline: string; origin_label: string } & Record<string, unknown>) | null;
      generation_request?: { request_id: string; kind: string; status: string } | null;
    };
    expect(startedData.session.session_id).toBeTruthy();

    let activeQuestion = startedData.question;
    if (startedData.phase === "generation" && startedData.generation_request) {
      const genReqId = startedData.generation_request.request_id;
      const genClaimed = await client.callTool({
        name: "pmal_claim_host_job",
        arguments: { request_id: genReqId },
      });
      expect(genClaimed.isError).not.toBe(true);
      const genContext = genClaimed.structuredContent as {
        generation_brief: { evidence: Array<{ id: string }>; difficulty: number; concept_key: string };
      };
      const firstEvidenceId = genContext.generation_brief.evidence[0]?.id;
      expect(firstEvidenceId).toBeTruthy();

      const genCompleted = await client.callTool({
        name: "pmal_complete_generation_job",
        arguments: {
          request_id: genReqId,
          model: "e2e-test-model",
          draft: {
            statement: "Em conformidade com o regime normativo aplicável à Polícia Militar de Alagoas, o dispositivo analisado incide diretamente na hipótese concreta descrita.",
            answer: "C",
            rationale: "A assertiva reproduz corretamente a regra extraída da evidência oficial vinculada ao caso concreto.",
            construction_pattern: "aplicacao_direta",
            difficulty: genContext.generation_brief.difficulty,
            concept: genContext.generation_brief.concept_key,
            decisive_expression: "incide diretamente na hipótese concreta",
            trap: "Trocar regra geral por exceção inexistente.",
            distinction: "Distinção entre incidência normativa direta e exceção legal.",
            evidence_links: [{ evidence_id: firstEvidenceId!, claim_key: "fundamento_principal" }],
          },
        },
      });
      expect(genCompleted.isError).not.toBe(true);
      const genStatus = await client.callTool({
        name: "pmal_get_host_job_status",
        arguments: { request_id: genReqId },
      });
      expect(genStatus.isError).not.toBe(true);
      const statusData = genStatus.structuredContent as {
        status: string;
        result: { id: string; statement: string; discipline: string; origin_label: string } & Record<string, unknown>;
      };
      expect(statusData.status).toBe("completed");
      activeQuestion = statusData.result;
    }

    expect(activeQuestion).toBeTruthy();
    expect(activeQuestion!.statement.length).toBeGreaterThan(10);
    expect("answer" in activeQuestion!).toBe(false);
    expect("rationale" in activeQuestion!).toBe(false);

    // 3. Responder e preparar próxima questão
    const submitted = await client.callTool({
      name: "pmal_submit_and_prepare",
      arguments: {
        session_id: startedData.session.session_id,
        question_id: activeQuestion!.id,
        answer: "C",
        confidence: 2,
        attempt_id: "att-e2e-1",
      },
    });
    expect(submitted.isError).not.toBe(true);
    const submittedData = submitted.structuredContent as {
      attempt_id: string;
      grading: { expected_answer: string; rationale: string; evidence: unknown[] };
      session_summary: { attempts: number };
      next_item: { kind: string };
    };
    expect(submittedData.attempt_id).toBe("att-e2e-1");
    expect(["C", "E"]).toContain(submittedData.grading.expected_answer);
    expect(submittedData.grading.rationale.length).toBeGreaterThan(5);
    expect(submittedData.session_summary.attempts).toBe(1);
    expect(["question", "generation", "terminal"]).toContain(submittedData.next_item.kind);

    // 4. Fluxo completo de dissecação (request -> claim -> complete -> status)
    const reqDissect = await client.callTool({
      name: "pmal_request_dissection_job",
      arguments: {
        request_id: "dis-e2e-1",
        attempt_id: "att-e2e-1",
        user_message: "Qual o ponto decisivo deste item?",
      },
    });
    expect(reqDissect.isError).not.toBe(true);
    expect(reqDissect.structuredContent).toMatchObject({
      request_id: "dis-e2e-1",
      kind: "dissection",
      status: "pending",
    });

    const claimed = await client.callTool({
      name: "pmal_claim_host_job",
      arguments: { request_id: "dis-e2e-1" },
    });
    expect(claimed.isError).not.toBe(true);
    expect(claimed.structuredContent).toMatchObject({
      request_id: "dis-e2e-1",
      kind: "dissection",
      attempt_id: "att-e2e-1",
    });

    const completed = await client.callTool({
      name: "pmal_complete_dissection_job",
      arguments: {
        request_id: "dis-e2e-1",
        assistant_message: "A expressão decisiva delimita a aplicação normativa ao caso concreto.",
        model: "e2e-test-model",
      },
    });
    expect(completed.isError).not.toBe(true);

    const status = await client.callTool({
      name: "pmal_get_host_job_status",
      arguments: { request_id: "dis-e2e-1" },
    });
    expect(status.isError).not.toBe(true);
    expect(status.structuredContent).toMatchObject({
      request_id: "dis-e2e-1",
      status: "completed",
      result: {
        assistant_message: "A expressão decisiva delimita a aplicação normativa ao caso concreto.",
      },
    });

    // 5. Aprovar e revogar exemplar
    const approved = await client.callTool({
      name: "pmal_set_exemplar",
      arguments: { question_id: activeQuestion!.id, action: "approve" },
    });
    expect(approved.isError).not.toBe(true);
    expect(approved.structuredContent).toMatchObject({
      question_id: activeQuestion!.id,
      state: "approved",
    });

    const revoked = await client.callTool({
      name: "pmal_set_exemplar",
      arguments: {
        question_id: activeQuestion!.id,
        action: "revoke",
        reason: "teste e2e",
      },
    });
    expect(revoked.isError).not.toBe(true);
    expect(revoked.structuredContent).toMatchObject({
      question_id: activeQuestion!.id,
      state: "revoked",
    });

    // 6. Encerrar sessão explicitamente
    const ended = await client.callTool({
      name: "pmal_end_session",
      arguments: { session_id: startedData.session.session_id, operation_id: "end-e2e-1" },
    });
    expect(ended.isError).not.toBe(true);
    expect(ended.structuredContent).toMatchObject({
      session_id: startedData.session.session_id,
      status: "completed",
      attempts: 1,
    });

    // 7. Exportar resumo para Canvas em <PMAL_DATA_DIR>/exports/painel-pmal-oficial.md
    const exported = await client.callTool({ name: "pmal_export_canvas_summary", arguments: {} });
    expect(exported.isError).not.toBe(true);
    const exportPath = path.join(tempDir, "exports", "painel-pmal-oficial.md");
    expect(existsSync(exportPath)).toBe(true);
    const exportedFile = await readFile(exportPath, "utf8");
    expect(exportedFile).toContain("PMAL");

    // 8. Recursos HTML MCP App (study + dashboard)
    const studyRes = await client.readResource({ uri: STUDY_URI });
    const dashRes = await client.readResource({ uri: DASHBOARD_URI });
    const studyItem = studyRes.contents[0];
    const dashItem = dashRes.contents[0];
    expect(studyItem?.mimeType).toBe("text/html;profile=mcp-app");
    expect(dashItem?.mimeType).toBe("text/html;profile=mcp-app");
    expect(studyItem && "text" in studyItem ? studyItem.text : "").toContain('id="root"');
    expect(dashItem && "text" in dashItem ? dashItem.text : "").toContain('id="root"');
  }, 60_000);
});