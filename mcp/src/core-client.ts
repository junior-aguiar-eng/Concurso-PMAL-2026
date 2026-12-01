import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { CliEnvelopeSchema, type CliEnvelope } from "./schemas.js";

export const MAX_STDOUT_BYTES = 2 * 1024 * 1024;
export interface CoreCaller { call(command: string, input: Record<string, unknown>): Promise<CliEnvelope>; close?(): Promise<void>; }
export type WorkerSpawner = (executable: string, args: string[], options: Parameters<typeof spawn>[2]) => ChildProcessWithoutNullStreams;

export const DEFAULT_TIMEOUT_MS = 30_000;
export type Runner = { kind: "python" | "uv"; executable: string };

class NonRetryableCoreError extends Error {}

function configured(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  // Campo opcional não preenchido no Claude Desktop pode chegar com "${user_config.x}".
  return trimmed && !trimmed.includes("${") ? trimmed : undefined;
}

/**
 * PMAL_PYTHON (interpretador >= 3.12) dispensa o uv: o núcleo não tem dependências externas.
 * Sem ele, usa o uv; PMAL_UV aceita caminho absoluto, pois o Claude Desktop não herda o PATH do terminal.
 */
export function resolveRunner(env: NodeJS.ProcessEnv = process.env): Runner {
  const python = configured(env.PMAL_PYTHON);
  if (python) return { kind: "python", executable: python };
  return { kind: "uv", executable: configured(env.PMAL_UV) ?? "uv" };
}

export function resolveTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.PMAL_TIMEOUT_MS);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS;
}

export function workerCommand(runner: Runner, projectRoot: string, databasePath?: string): { args: string[]; env: Record<string, string> } {
  const workerArgs = ["-m", "pmal_study.worker", "--project-root", projectRoot];
  if (databasePath) workerArgs.push("--database", databasePath);
  return runner.kind === "python"
    ? { args: workerArgs, env: { PYTHONPATH: path.join(projectRoot, "src") } }
    : { args: ["run", "--quiet", "--project", projectRoot, "python", ...workerArgs], env: {} };
}

export function initializeBundledDatabase(
  projectRoot: string,
  dataDirectory = configured(process.env.PMAL_DATA_DIR) ?? path.join(os.homedir(), ".codex", "state", "treinador-pmal-oficial"),
): string {
  mkdirSync(dataDirectory, { recursive: true });
  const database = path.join(dataDirectory, "pmal-study.db");
  const seed = path.join(projectRoot, "corpus", "pmal-study-seed.db");
  if (existsSync(seed) && !existsSync(database)) copyFileSync(seed, database);
  return database;
}

export function parsePythonOutput(stdout: string): CliEnvelope {
  if (Buffer.byteLength(stdout, "utf8") > MAX_STDOUT_BYTES) throw new NonRetryableCoreError("O worker excedeu o limite de stdout de 2 MiB.");
  let payload: unknown;
  try { payload = JSON.parse(stdout.trim()); } catch { throw new NonRetryableCoreError("O worker violou o contrato JSONL."); }
  const parsed = CliEnvelopeSchema.safeParse(payload);
  if (!parsed.success) throw new NonRetryableCoreError("O worker devolveu um envelope fora do contrato JSON.");
  return parsed.data;
}

type Pending = { resolve(value: CliEnvelope): void; reject(error: Error): void; timer: NodeJS.Timeout };

export class CoreClient implements CoreCaller {
  readonly projectRoot: string;
  private readonly databasePath?: string;
  private child?: ChildProcessWithoutNullStreams;
  private ready?: Promise<void>;
  private readyResolve?: () => void;
  private readyReject?: (error: Error) => void;
  private readyTimer?: NodeJS.Timeout;
  private buffer = "";
  private decoder = new StringDecoder("utf8");
  private pending = new Map<string, Pending>();
  private sequence = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;
  private stderrTail = "";
  private readonly runner: Runner;

  constructor(
    projectRoot: string,
    private readonly spawnWorker: WorkerSpawner = (executable, args, options) => spawn(executable, args, options) as ChildProcessWithoutNullStreams,
    databasePath?: string,
    dataDirectory?: string,
    private readonly defaultTimeoutMs = resolveTimeoutMs(),
    runner: Runner = resolveRunner(),
  ) {
    this.runner = runner;
    if (!path.isAbsolute(projectRoot)) throw new Error("projectRoot deve ser absoluto.");
    this.projectRoot = path.resolve(projectRoot);
    this.databasePath = databasePath ?? initializeBundledDatabase(this.projectRoot, dataDirectory);
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    if (this.closed) return Promise.reject(new NonRetryableCoreError("O worker já foi encerrado."));
    const { args, env } = workerCommand(this.runner, this.projectRoot, this.databasePath);
    const executable = this.runner.executable;
    this.decoder = new StringDecoder("utf8");
    this.stderrTail = "";
    this.ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    const child = this.spawnWorker(executable, args, {
      cwd: this.projectRoot,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...env, PYTHONUTF8: "1" },
    });
    this.child = child;
    this.readyTimer = setTimeout(() => {
      if (this.child !== child) return;
      child.kill();
      this.fail(new Error("O worker Python excedeu o tempo limite ao iniciar."));
    }, this.defaultTimeoutMs);
    child.stdout.on("data", (chunk: Buffer) => this.consume(this.decoder.write(chunk)));
    child.stderr?.on("data", (chunk: Buffer) => { this.stderrTail = (this.stderrTail + chunk.toString("utf8")).slice(-2_000); });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (this.child !== child) return;
      this.fail(error.code === "ENOENT"
        ? new NonRetryableCoreError(`Executável "${executable}" não encontrado. Configure PMAL_PYTHON (Python >= 3.12) ou PMAL_UV com caminho absoluto.`)
        : error);
    });
    child.on("close", () => {
      if (this.child !== child) return;
      const detail = this.stderrTail.trim().split(/\r?\n/).slice(-3).join(" | ");
      this.fail(new Error(detail ? `O worker Python foi encerrado. stderr: ${detail}` : "O worker Python foi encerrado."));
    });
    return this.ready;
  }

  private consume(chunk: string): void {
    this.buffer += chunk;
    if (Buffer.byteLength(this.buffer, "utf8") > MAX_STDOUT_BYTES) {
      this.child?.kill();
      this.fail(new NonRetryableCoreError("O worker excedeu o limite de stdout de 2 MiB."));
      return;
    }
    for (;;) {
      const newline = this.buffer.indexOf("\n");
      if (newline < 0) return;
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      let value: any;
      try { value = JSON.parse(line); } catch {
        this.child?.kill();
        this.fail(new NonRetryableCoreError("O worker violou o contrato JSONL."));
        return;
      }
      if (value?.type === "ready") {
        if (this.readyTimer) { clearTimeout(this.readyTimer); this.readyTimer = undefined; }
        this.readyResolve?.();
        continue;
      }
      const id = String(value?.id ?? "");
      const pending = this.pending.get(id);
      if (!pending) continue;
      clearTimeout(pending.timer);
      this.pending.delete(id);
      const parsed = CliEnvelopeSchema.safeParse({ ok: value.ok, ...(value.ok ? { data: value.data } : { error: value.error }) });
      if (!parsed.success) pending.reject(new NonRetryableCoreError("O worker devolveu um envelope fora do contrato JSON."));
      else pending.resolve(parsed.data);
    }
  }

  private fail(error: Error): void {
    if (this.readyTimer) { clearTimeout(this.readyTimer); this.readyTimer = undefined; }
    this.readyReject?.(error);
    this.ready = undefined;
    this.readyResolve = undefined;
    this.readyReject = undefined;
    this.child = undefined;
    this.buffer = "";
    this.decoder = new StringDecoder("utf8");
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
  }

  private async callOnce(command: string, input: Record<string, unknown>): Promise<CliEnvelope> {
    await this.start();
    const child = this.child;
    if (!child) throw new Error("O worker Python não iniciou.");
    const id = String(++this.sequence);
    const timeoutMs = command === "refresh-corpus" ? 600_000 : this.defaultTimeoutMs;
    return new Promise<CliEnvelope>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        child.kill();
        reject(new Error("O worker Python excedeu o tempo limite."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ id, command, payload: input }) + "\n", (error) => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
      });
    });
  }

  async call(command: string, input: Record<string, unknown>): Promise<CliEnvelope> {
    const run = this.queue.then(async () => {
      try {
        return await this.callOnce(command, input);
      } catch (error) {
        if (error instanceof NonRetryableCoreError || this.closed) throw error;
        const readOnly = ["dashboard", "review-queue", "worker-info"].includes(command);
        const idempotentWrite = ["operation_id", "attempt_id", "exchange_id", "job_id", "request_id"].some(
          (key) => typeof input[key] === "string" && input[key],
        );
        if (!readOnly && !idempotentWrite) throw error;
        this.child?.kill();
        this.fail(error instanceof Error ? error : new Error(String(error)));
        return await this.callOnce(command, input);
      }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.readyTimer) { clearTimeout(this.readyTimer); this.readyTimer = undefined; }
    const child = this.child;
    if (!child) return;
    child.stdin.end();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { child.kill(); resolve(); }, 2_000);
      child.once("close", () => { clearTimeout(timer); resolve(); });
    });
  }
}
