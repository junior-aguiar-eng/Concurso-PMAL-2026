import type {
  DashboardSnapshot,
  DissectionExchange,
  HostJobStatus,
  PublicQuestion,
} from "../shared/types.js";

export interface StudyBridge {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
  dispatchJob(requestId: string): Promise<void>;
  requestDisplayMode(mode: "inline" | "fullscreen"): Promise<void>;
}

export interface StudyAppLike {
  ontoolresult?: ((result: unknown) => void) | null;
  connect(): Promise<unknown>;
  callServerTool(params: { name: string; arguments: Record<string, unknown> }): Promise<unknown>;
  getHostCapabilities?(): { message?: unknown } | undefined;
  sendMessage(params: {
    role: "user";
    content: Array<{ type: "text"; text: string }>;
  }): Promise<unknown>;
  requestDisplayMode(params: { mode: "inline" | "fullscreen" | "pip" }): Promise<unknown>;
}

export class HostJobError extends Error {
  readonly kind: "failed" | "timeout";

  constructor(kind: "failed" | "timeout", message: string) {
    super(message);
    this.kind = kind;
  }
}

export const makeOperationId = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function isPublicQuestion(value: unknown): value is PublicQuestion {
  return Boolean(value && typeof value === "object" && "statement" in value);
}

export function isDissectionExchange(value: unknown): value is DissectionExchange {
  return Boolean(value && typeof value === "object" && "assistant_message" in value);
}

export function isDashboardSnapshot(value: unknown): value is DashboardSnapshot {
  return Boolean(
    value &&
      typeof value === "object" &&
      "discipline_metrics" in value &&
      Array.isArray((value as DashboardSnapshot).discipline_metrics),
  );
}

export async function pollHostJob(
  bridge: StudyBridge,
  requestId: string,
  intervalMs: number,
  maxAttempts: number,
): Promise<HostJobStatus> {
  const initial = (await bridge.callTool("pmal_get_host_job_status", {
    request_id: requestId,
  })) as HostJobStatus;

  if (initial.status === "completed") return initial;
  if (initial.status === "failed") {
    throw new HostJobError(
      "failed",
      initial.error?.message ?? "O tutor não concluiu o trabalho interno.",
    );
  }
  if (initial.status === "pending") {
    await bridge.dispatchJob(requestId);
  }

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const current = (await bridge.callTool("pmal_get_host_job_status", {
      request_id: requestId,
    })) as HostJobStatus;
    if (current.status === "completed") return current;
    if (current.status === "failed") {
      throw new HostJobError(
        "failed",
        current.error?.message ?? "O tutor não concluiu o trabalho interno.",
      );
    }
    await sleep(intervalMs);
  }

  throw new HostJobError(
    "timeout",
    "O trabalho interno excedeu dois minutos. O estado foi preservado para retomada.",
  );
}