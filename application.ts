import { createOutput } from "@chrona-org/provider-kit/shell/output";
import { mkdir, realpath } from "node:fs/promises";
import { homedir, hostname, platform } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { createOperations, digestOf, openTranscriptStore, ProviderError, redact, runtimeBridge,
  type RemoteOutcome, type RuntimeCall } from "@chrona-org/provider-kit";
import { createDirectoryBrowser } from "@chrona-org/provider-kit/transport/directories";
import { createPreviewBridge, readPreview } from "@chrona-org/provider-kit/transport/preview-bridge";
import { directoryArgs } from "@chrona-org/provider-kit/transport/remote-protocol";
import { createDriver, runOptions } from "./driver";
import { endpoints, registration } from "./schema";

const healthState = (error: string | null) => ({ name: "Antigravity", supportsRunModel: true, complete: false,
  sandboxed: true, available: error === null, error });
const report = (event: string, error: unknown) => console.error(JSON.stringify({ component: "antigravity", event, error: redact(String(error), [], 300) }));
const transcriptFile = "antigravity-transcript.sqlite";
const transcriptBlockSize = 24_000;

export async function createApplication(data: string, call: RuntimeCall, {
  command = Bun.which("agy") ?? "", helperPath = process.env.CHRONA_PROCESS_HELPER, home = homedir(),
} = {}) {
  await mkdir(data, { recursive: true, mode: 0o700 });
  const root = await realpath(data);
  const workspace = join(root, "workspaces"), receipts = join(root, "receipts");
  const directories = await createDirectoryBrowser(home);
  const previews = createPreviewBridge();
  await Promise.all([workspace, receipts].map(path => mkdir(path, { recursive: true, mode: 0o700 })));
  const driver = createDriver({ command, workspace, receipts, helperPath });
  const operations = createOperations(join(root, "operations.sqlite"));
  const bridge = runtimeBridge(call);
  type Turn = Awaited<ReturnType<typeof driver.start>>;
  type Active = { turn: Promise<Turn | undefined>; done: Promise<void>; text: string; sessionDir: string };
  const active = new Map<string, Active>();
  const contexts = new Map<string, string>();
  let probe: { expires: number; result: ReturnType<typeof driver.catalog> } | undefined;
  let registeredImages: boolean | undefined;
  let closing = false;

  async function register() {
    const images = command ? (await catalog().catch(() => undefined))?.images ?? false : false;
    if (registeredImages === images) return;
    await call("agent.register", { ...registration, capabilities: { ...registration.capabilities, images } });
    registeredImages = images;
  }
  function catalog() {
    if (!probe || probe.expires < Date.now()) {
      const result = driver.catalog().catch(error => {
        report("probe_failed", error);
        throw error;
      });
      probe = { expires: Date.now() + 30_000, result };
    }
    return probe.result;
  }
  async function health() {
    try { await catalog(); return healthState(null); }
    catch (error) {
      return healthState(error instanceof z.ZodError ? "Antigravity returned an incompatible ACP response." : redact(String(error), [], 300));
    }
  }
  async function publish(id: string, outcome: RemoteOutcome, callbacks: string) {
    await bridge.event(callbacks, { kind: "settled", operationId: id, outcome });
  }
  async function settle(id: string, outcome: RemoteOutcome, callbacks?: string) {
    if (operations.status(id).outcome) return;
    operations.record(id, { kind: "settled", outcome });
    const entry = active.get(id);
    if (entry && contexts.get(entry.sessionDir) === id) contexts.delete(entry.sessionDir);
    if (callbacks) await publish(id, outcome, callbacks);
  }
  async function status(id: string) {
    const state = operations.status(id);
    if (state.outcome || active.has(id)) return state;
    if (!operations.cancelPending(id, true)) {
      const stopped = await driver.recoverStop(operations.launchId(id));
      if (stopped) await settle(id, stopped);
    }
    return operations.status(id);
  }
  function start(raw: unknown) {
    const run = endpoints.start.input.parse(raw);
    const { operationId: id, callbacks, sessionDir } = run;
    const digest = digestOf(run);
    if (operations.claimed(id, digest)) return { operationId: id };
    if (closing || contexts.has(sessionDir)) throw new ProviderError("conflict", "Antigravity conversation is busy or the module is stopping");
    operations.claim(id, digest);
    contexts.set(sessionDir, id);
    const entry: Active = { turn: Promise.resolve(undefined), done: Promise.resolve(), text: "", sessionDir };
    active.set(id, entry);
    let launched = false;
    const output = callbacks ? createOutput(value => bridge.event(callbacks, { kind: "output", value }),
      error => report("output_delivery_failed", error)) : undefined;
    entry.turn = Promise.resolve().then(async () => {
      const options = runOptions.safeParse(run.providerOptions ?? {});
      const error = !options.success ? "Invalid Antigravity model or thinking options"
        : run.resources === "minimal" ? "Antigravity does not support restricted Chrona delegation"
        : run.model && options.data.model && run.model !== options.data.model ? "Antigravity model conflicts with the admitted model"
          : !command ? "Antigravity CLI (agy) was not found on the Chrona host" : null;
      if (error) {
        await settle(id, { outcome: "unavailable", sessionId: null, error }, callbacks);
        return undefined;
      }
      return driver.start(run, launchId => {
        operations.markLaunched(id, launchId);
        launched = true;
      }, chunk => {
        entry.text += chunk;
        output?.append(chunk);
      }, (value, signal) => bridge.question(callbacks, value, signal, report), bridge.turn(callbacks, run.tools));
    });
    entry.done = entry.turn.then(async turn => {
      if (!turn) return;
      let outcome = await turn.done;
      if (entry.text) {
        try {
          const store = openTranscriptStore(sessionDir, [], transcriptFile);
          try {
            const text = redact(entry.text, [], entry.text.length + 16);
            const blocks = text.match(/.{1,24000}/gsu) ?? [];
            const at = new Date().toISOString();
            for (const [index, block] of blocks.entries()) {
              store.append(id, index + 1, { at, messageId: id, kind: "text", text: block });
            }
          } finally { store.close(); }
        } catch (error) {
          report("transcript_failed", error);
          outcome = { ...outcome, outcome: "failed", error: "Antigravity transcript could not be saved" };
        }
      }
      await output?.close();
      entry.text = "";
      await settle(id, outcome, callbacks);
    }).catch(async error => {
      // A launched turn requires a guardian receipt before publishing any terminal result.
      report("operation_failed", error);
      const prior = operations.status(id).outcome;
      if (prior) return;
      if (!launched) {
        await settle(id, { outcome: run.deadline && Date.now() >= Date.parse(run.deadline) ? "timed_out" : "failed",
          sessionId: null, error: redact(String(error), [], 300) }, callbacks);
      }
    }).catch(error => report("settlement_delivery_failed", error)).finally(() => {
      active.delete(id);
      if (contexts.get(sessionDir) === id) contexts.delete(sessionDir);
    });
    return { operationId: id };
  }
  async function abort(id: string) {
    if (operations.cancelPending(id, true) || (await status(id)).outcome) return { requested: true };
    const turn = await active.get(id)?.turn;
    if (!turn && !operations.status(id).outcome) throw new ProviderError("unknown", "Antigravity stop is unconfirmed");
    await turn?.abort();
    return { requested: true };
  }
  async function inspect(raw: unknown) {
    const { query, version, args, operationId } = endpoints.inspect.input.parse(raw);
    if (query === "preview" && version === 2 && operationId) {
      const { cwd, ...input } = args;
      const root = z.string().min(1).parse(cwd);
      const data = await previews.inspect(version, input, async (request, signal) => {
        const browser = await createDirectoryBrowser(root, [root]);
        if (browser.defaultCwd !== root || browser.policy.allowedRoots[0] !== root) {
          throw new ProviderError("forbidden", "Run working directory changed");
        }
        const path = resolve(root, request.path);
        const suffix = relative(root, path);
        if (suffix === ".." || suffix.startsWith(`..${sep}`) || isAbsolute(suffix)) {
          throw new ProviderError("forbidden", "File is outside the Run working directory");
        }
        return readPreview(browser, { ...request, path, baseDir: undefined }, signal);
      });
      return { query, version, data };
    }
    if (version !== 1 || operationId) throw new ProviderError("invalid", "Unsupported Antigravity inspection");
    switch (query) {
      case "environment":
        z.strictObject({}).parse(args);
        return { query, version, data: { locality: "local", hostId: "local", hostName: hostname(), driver: "antigravity", driverLabel: "Antigravity",
          platform: platform(), homeDir: directories.homeDir, defaultCwd: directories.defaultCwd, directoryPolicy: directories.policy } };
      case "directories": {
        const { path, includeHidden } = directoryArgs.parse(args);
        return { query, version, data: await directories.list(path, includeHidden) };
      }
      case "models":
        z.strictObject({}).parse(args);
        return { query, version, data: (await catalog()).models };
      default: throw new ProviderError("invalid", "Unsupported Antigravity inspection");
    }
  }

  return {
    async activate() { registeredImages = undefined; await register(); },
    resume() { /* The kernel reads the original operation status after restart. */ },
    async refresh() { await register(); },
    async stop() {
      closing = true;
      previews.stop();
      await Promise.allSettled([...active].map(async ([id, entry]) => {
        try { await abort(id); } catch (error) { report("shutdown_stop_failed", error); }
        await entry.done;
      }));
      await driver.closeIdle();
      operations.close();
    },
    async handle(name: keyof typeof endpoints, raw: unknown) {
      switch (name) {
        case "health": endpoints.health.input.parse(raw); return health();
        case "start": return start(raw);
        case "status": return status(endpoints.status.input.parse(raw).operationId);
        case "abort": return abort(endpoints.abort.input.parse(raw).operationId);
        case "release": operations.release(endpoints.release.input.parse(raw).operationId); return { released: true };
        case "inject": {
          const { operationId, message, images } = endpoints.inject.input.parse(raw);
          const turn = await active.get(operationId)?.turn;
          if (!turn) throw new ProviderError("conflict", "Antigravity turn is inactive");
          await turn.inject(message, images);
          return { accepted: true };
        }
        case "transcript": {
          const { sessionDir, runId, limit, page, cursor } = endpoints.transcript.input.parse(raw);
          const store = openTranscriptStore(sessionDir, [], transcriptFile);
          try {
            if (page) return store.page(limit, cursor);
            const entry = runId && active.get(runId);
            if (!entry || entry.sessionDir !== sessionDir || !entry.text) return store.tail(limit);
            return [...(limit > 1 ? store.tail(limit - 1) : []),
              { id: runId, at: new Date().toISOString(), kind: "text", text: redact(entry.text, [], transcriptBlockSize), partial: true }];
          } finally { store.close(); }
        }
        case "inspect": return inspect(raw);
        case "settings": {
          endpoints.settings.input.parse(raw);
          const result = await health();
          return { version: 1, sections: [], values: {}, banners: [{ tone: result.available ? "success" : "warning",
            text: result.error ?? "Antigravity CLI is ready. Select Antigravity in Chat." }] };
        }
      }
    },
  };
}
