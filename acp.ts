import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import type { localProcessLauncher } from "@chrona-org/provider-kit/transport/local";

type Child = ReturnType<ReturnType<typeof localProcessLauncher>["launch"]>;
type Frame = { jsonrpc?: string; id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { code?: number } };

export class AcpError extends Error {
  constructor(method: string, readonly code: number) {
    super(code === -32000 ? "Antigravity authentication required. Run agy acp --login as the Chrona service user." : `Antigravity ${method} failed (ACP ${code})`);
  }
}

type PermissionOutcome = { outcome: "cancelled" } | { outcome: "selected"; optionId: string };
const cancelledPermission = { outcome: "cancelled" } as const;

export function connectAcp(child: Child, update: (params: unknown) => void,
  permission?: (params: unknown, signal: AbortSignal) => Promise<PermissionOutcome>) {
  const { stdin, stdout, stderr, closed } = child;
  if (!stdin || !stdout) throw new Error("Antigravity ACP requires stdio");
  // CLI diagnostics can contain local paths, prompt text, or authentication details.
  stderr?.resume();
  const pending = new Map<number, { method: string; resolve: (result: unknown) => void; reject: (error: Error) => void }>();
  let nextId = 0;
  let ended: Error | undefined;
  let stopping: Promise<void> | undefined;
  let permissions = new AbortController();
  const pendingPermissions = new Set<number | string>();

  function fail(error: Error) {
    if (ended) return;
    ended = error;
    permissions.abort();
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  }
  function send(frame: object) {
    if (ended) throw ended;
    stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
  }
  async function answerPermission(id: number | string, params: unknown) {
    if (pendingPermissions.has(id)) return;
    pendingPermissions.add(id);
    const signal = permissions.signal;
    let outcome: PermissionOutcome = cancelledPermission;
    try {
      if (!signal.aborted && permission) outcome = await permission(params, signal);
      if (!signal.aborted && pendingPermissions.has(id) && !ended && !stopping) send({ id, result: { outcome } });
    } finally { if (!signal.aborted) pendingPermissions.delete(id); }
  }
  stdin.on("error", () => fail(new Error("Antigravity ACP stdin failed")));
  const lines = createInterface({ input: stdout });
  lines.on("error", () => fail(new Error("Antigravity ACP stdout failed")));
  lines.on("close", () => fail(new Error("Antigravity ACP closed its output")));
  void closed.then(({ code }) => fail(new Error(`Antigravity exited (${code ?? "signal"})`)),
    () => fail(new Error("Antigravity process stop is unconfirmed")));
  lines.on("line", (line: string) => {
    if (!line.trim() || ended) return;
    try {
      const frame: Frame = JSON.parse(line);
      if (frame.jsonrpc !== "2.0") throw new Error("Unexpected ACP protocol frame");
      if (typeof frame.method === "string") {
        if (frame.id !== undefined) {
          if (frame.method === "session/request_permission") {
            void answerPermission(frame.id, frame.params).catch(error => fail(new Error("Antigravity ACP permission response failed", { cause: error })));
          } else {
            send({ id: frame.id, error: { code: -32601, message: "Chrona does not support this ACP client method" } });
          }
        } else if (frame.method === "session/update") update(frame.params);
      } else if (typeof frame.id === "number") {
        const request = pending.get(frame.id);
        if (!request) return;
        pending.delete(frame.id);
        if (frame.error) request.reject(new AcpError(request.method, Number(frame.error.code)));
        else request.resolve(frame.result);
      }
    } catch (error) {
      fail(new Error("Antigravity ACP event handling failed", { cause: error }));
    }
  });

  return {
    async request(method: string, params: object, timeoutMs: number | null = 10_000) {
      const id = ++nextId;
      const response = Promise.withResolvers<unknown>();
      pending.set(id, { method, ...response });
      const timer = timeoutMs === null ? undefined : setTimeout(() => response.reject(new Error(`Antigravity ${method} timed out`)), timeoutMs);
      try {
        send({ id, method, params });
        return await response.promise;
      } finally {
        clearTimeout(timer);
        pending.delete(id);
      }
    },
    resetPermissions() { permissions = new AbortController(); },
    cancel(sessionId: string) {
      permissions.abort();
      send({ method: "session/cancel", params: { sessionId } });
      for (const id of pendingPermissions) send({ id, result: { outcome: cancelledPermission } });
      pendingPermissions.clear();
    },
    stop() {
      return stopping ??= (async () => {
        permissions.abort();
        if (!stdin.writableEnded && !stdin.destroyed) stdin.end();
        const grace = new AbortController();
        try { await Promise.race([closed, delay(750, undefined, { signal: grace.signal, ref: false })]); }
        finally { grace.abort(); child.kill(); }
        await closed;
      })();
    },
  };
}
