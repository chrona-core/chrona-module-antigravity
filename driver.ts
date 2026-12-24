import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { providerModelsV1, type ProviderEvents } from "@chrona-org/provider-kit/contracts";
import { processCapability } from "@chrona-org/provider-kit/process";
import { z } from "zod";
import { digestOf, ProviderError, redact, type RemoteOutcome } from "@chrona-org/provider-kit";
import { localContext, localProcessLauncher } from "@chrona-org/provider-kit/transport/local";
import { createNativeTurnBridge, type TurnCallbacks } from "@chrona-org/provider-kit/shell/native-turn";
import { AcpError, connectAcp } from "./acp";
import type { endpoints } from "./schema";

const selection = z.object({ value: z.string().min(1).max(500), name: z.string().min(1).max(500) });
const config = z.object({ id: z.string(), type: z.literal("select"), currentValue: z.string(),
  options: z.array(z.union([selection, z.object({ options: z.array(selection) })])) });
const session = z.object({ sessionId: z.string().min(1).max(512), configOptions: z.array(z.unknown()).nullish() });
const init = z.object({ protocolVersion: z.literal(1), agentCapabilities: z.object({ promptCapabilities: z.object({ image: z.boolean().optional() }).optional(), sessionCapabilities: z.object({ resume: z.object({}) }),
  _meta: z.object({ antigravity: z.object({ systemPrompt: z.object({ append: z.literal(true) }) }) }).optional() }) });
const textUpdate = z.object({ sessionId: z.string(), update: z.object({ sessionUpdate: z.literal("agent_message_chunk"),
  content: z.object({ type: z.literal("text"), text: z.string() }) }) });
const stopReason = z.object({ stopReason: z.string() });
const toolCallDetails = z.object({ toolCallId: z.string().min(1), title: z.string().nullish(), kind: z.string().nullish(),
  rawInput: z.json().optional(), locations: z.array(z.object({ path: z.string() })).nullish() });
function mergeToolCall(previous: z.infer<typeof toolCallDetails> | undefined, update: z.infer<typeof toolCallDetails>) {
  return { ...previous, ...Object.fromEntries(Object.entries(update).filter(([, value]) => value != null)), toolCallId: update.toolCallId };
}
const toolUpdate = z.object({ sessionId: z.string(), update: toolCallDetails.extend({ sessionUpdate: z.enum(["tool_call", "tool_call_update"]) }) });
const permissionRequest = z.object({ sessionId: z.string(), toolCall: toolCallDetails,
  options: z.array(z.object({ optionId: z.string().min(1), name: z.string().min(1) })).min(1).max(30) });
export const runOptions = z.strictObject({ model: z.string().min(1).max(500).optional(), thinking: z.string().min(1).max(64).optional() });

type Run = z.infer<typeof endpoints.start.input> & { providerOptions: z.infer<typeof runOptions> };
type Catalog = z.infer<typeof providerModelsV1>;
function promptContent(text: string, images: Run["images"], supportsImages: boolean) {
  if (images?.length && !supportsImages) throw new ProviderError("invalid", "This Antigravity CLI does not advertise image input");
  return [{ type: "text", text }, ...(images ?? []).map(({ mime, base64 }) => ({ type: "image", mimeType: mime, data: base64 }))];
}
const configOption = (options: unknown[] | null | undefined, key: string) => {
  for (const option of options ?? []) {
    const result = config.safeParse(option);
    if (result.success && result.data.id === key) return result.data;
  }
};
const choices = (option: z.infer<typeof config> | undefined) => option?.options.flatMap(item => "options" in item ? item.options : [item]) ?? [];

export function createDriver({ command, workspace, receipts, helperPath }: {
  command: string; workspace: string; receipts: string; helperPath?: string;
}) {
  const options = { helperPath, env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("CHRONA_"))) };
  const args = ["acp", "--sandbox", "--disable-telemetry"];
  type Connection = { rpc: ReturnType<typeof connectAcp>; bridge: ReturnType<typeof createNativeTurnBridge>; launchId: string; cwd: string; sessionId?: string; images?: boolean;
    update?: (raw: unknown) => void; ask?: Parameters<typeof connectAcp>[2]; idle?: ReturnType<typeof setTimeout> };
  const parked = new Map<string, Connection>();
  async function close(connection: Connection) {
    clearTimeout(connection.idle);
    connection.bridge.close();
    await connection.rpc.stop();
  }
  const pluginList = z.array(z.object({ name: z.string(), version: z.string(), enabled: z.boolean(), mcpServers: z.array(z.string()).optional(), hooks: z.array(z.string()).optional() }));
  async function assertPlugin() {
    const child = localProcessLauncher(receipts, randomUUID()).launch(command, ["plugin", "list", "--json"], { ...options, cwd: workspace, timeoutMs: 5000 }, false);
    child.stdin?.end();
    child.stderr?.resume();
    let output = "";
    try {
      for await (const chunk of child.stdout!) {
        output += String(chunk);
        if (output.length > 200_000) throw new Error("Antigravity plugin list is too large");
      }
      const { code } = await child.closed;
      const listed = code === 0 && pluginList.safeParse(JSON.parse(output)).data;
      if (listed && listed.some(plugin => plugin.name === "chrona-turn" && plugin.enabled && plugin.version === "1.0.0" &&
        plugin.hooks?.includes("chrona-turn") && plugin.mcpServers?.includes("chrona"))) return;
    } catch (error) {
      console.error(JSON.stringify({ component: "antigravity", event: "plugin_probe_failed", type: (error as Error).name }));
      child.kill();
      await child.closed;
    }
    throw new ProviderError("conflict", "Install and enable the Chrona turn plugin (chrona-turn 1.0.0) for this Antigravity service profile.");
  }
  const initialize = async (rpc: ReturnType<typeof connectAcp>) => init.parse(await rpc.request("initialize", {
    protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "chrona", version: "1" },
  }));

  async function catalog(): Promise<{ models: Catalog; images: boolean }> {
    if (!command) throw new Error("Antigravity CLI (agy) was not found on the Chrona host.");
    const capability = processCapability(options);
    if (!capability.available) throw new Error(capability.reason ?? "Process supervision unavailable");
    await access(command, constants.X_OK);
    await assertPlugin();
    const launcher = localProcessLauncher(receipts, randomUUID());
    const rpc = connectAcp(launcher.launch(command, args, { ...options, cwd: workspace, timeoutMs: 20_000 }, false), () => undefined);
    try {
      const { agentCapabilities } = await initialize(rpc);
      const { sessionId, configOptions } = session.parse(await rpc.request("session/new", { cwd: workspace, mcpServers: [] }));
      await rpc.request("session/close", { sessionId });
      const model = configOption(configOptions, "model");
      const thinking = configOption(configOptions, "thought_level");
      const effortOptions = choices(thinking).map(item => item.value);
      const effort = thinking && effortOptions.length ? { options: effortOptions, default: thinking.currentValue } : null;
      return { images: agentCapabilities.promptCapabilities?.image === true,
        models: providerModelsV1.parse({ defaultModel: model?.currentValue ?? null, nextCursor: null,
          models: choices(model).map(item => ({ id: item.value, label: item.name,
            effort: item.value === model?.currentValue ? effort : null })) }) };
    } finally { await rpc.stop(); }
  }

  async function recoverStop(operationId: string): Promise<RemoteOutcome | null> {
    const evidence = await localProcessLauncher(receipts, operationId).reconcile();
    return evidence ? { outcome: "failed", sessionId: null, error: evidence === "never_started"
      ? "Host stopped before Antigravity launched" : "Antigravity process stopped. The previous turn outcome is unknown." } : null;
  }

  async function start(run: Run, beforeLaunch: (launchId?: string) => void, onText: (text: string) => void, ask: ProviderEvents["question"], callbacks: TurnCallbacks) {
    const context = await localContext(workspace, digestOf(run.sessionDir));
    const marker = (id: string) => join(context.sessionDir, digestOf(id));
    let sessionId = run.sessionId;
    if (sessionId) await access(marker(sessionId)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      throw new ProviderError("forbidden", "Antigravity session does not belong to this Chrona conversation");
    });
    const deadline = run.deadline ? Date.parse(run.deadline) : Infinity;
    if (Date.now() >= deadline) throw new ProviderError("conflict", "Antigravity deadline elapsed before launch");
    const cwd = run.cwd;
    const prior = parked.get(run.sessionDir);
    parked.delete(run.sessionDir);
    const reused = prior && prior.cwd === cwd && prior.sessionId === sessionId ? prior : undefined;
    if (prior) clearTimeout(prior.idle);
    if (prior && !reused) await close(prior);
    try { await assertPlugin(); }
    catch (error) { if (reused) await close(reused); throw error; }
    let prompting = false;
    let supportsImages = false;
    let cancelled = false;
    let expired = false;
    let retain = false;
    let acceptingFollowUps = false;
    const followUps = new Set<Promise<unknown>>();
    const toolCalls = new Map<string, z.infer<typeof toolCallDetails>>();
    let aborting: Promise<void> | undefined;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    try { beforeLaunch(reused?.launchId); }
    catch (error) { if (reused) await close(reused); throw error; }
    const connection = reused ?? (() => {
      const bridge = createNativeTurnBridge();
      const launcher = localProcessLauncher(receipts, run.operationId);
      try {
        const connection: Connection = { bridge, cwd, launchId: run.operationId,
          rpc: connectAcp(launcher.launch(command, args, { ...options, cwd, env: { ...options.env, ...bridge.env } }),
            raw => connection.update?.(raw), (raw, signal) => connection.ask?.(raw, signal) ?? Promise.resolve({ outcome: "cancelled" })) };
        return connection;
      } catch (error) { bridge.close(); throw error; }
    })();
    const { rpc, bridge } = connection;
    bridge.bind((run.tools ?? []).map(({ reference: _reference, ...tool }) => tool), { ...callbacks, instructions: async () =>
      [run.systemPrompt, ...await callbacks.instructions()].filter(Boolean) });
    connection.update = raw => {
      if (!prompting) return;
      const event = textUpdate.safeParse(raw);
      if (event.success) {
        if (event.data.sessionId === sessionId) onText(event.data.update.content.text);
        return;
      }
      const update = toolUpdate.safeParse(raw);
      if (update.success && update.data.sessionId === sessionId) {
        const { sessionUpdate: _, ...fields } = update.data.update;
        const previous = toolCalls.get(fields.toolCallId);
        if (!previous && toolCalls.size >= 100) toolCalls.delete(toolCalls.keys().next().value!);
        toolCalls.set(fields.toolCallId, mergeToolCall(previous, fields));
      }
    };
    connection.ask = async (raw, signal) => {
      const request = permissionRequest.safeParse(raw);
      if (!prompting || cancelled || !request.success || request.data.sessionId !== sessionId || Date.now() >= deadline) return { outcome: "cancelled" };
      const { options } = request.data;
      const toolCall = mergeToolCall(toolCalls.get(request.data.toolCall.toolCallId), request.data.toolCall);
      const details = [toolCall.kind, toolCall.title?.trim() || `Tool call ${toolCall.toolCallId}`, ...new Set(toolCall.locations?.map(location => location.path)),
        toolCall.rawInput == null ? undefined : JSON.stringify(toolCall.rawInput)].filter(Boolean).join("\n");
      const answer = await ask({ method: "select", title: "Antigravity permission request", message: redact(details, [], 2000).slice(0, 2000),
        options: options.map(option => redact(option.name, [], 300).slice(0, 300)),
        timeoutMs: Math.min(300_000, Math.max(1, deadline - Date.now())) }, signal);
      const option = !signal.aborted && Date.now() < deadline && answer.decision === "submit" && typeof answer.value === "number"
        ? options[answer.value] : undefined;
      return option ? { outcome: "selected", optionId: option.optionId } : { outcome: "cancelled" };
    };

    const done = (async (): Promise<RemoteOutcome> => {
      try {
        if (reused) rpc.resetPermissions();
        else {
          const { agentCapabilities } = await initialize(rpc);
          connection.images = agentCapabilities.promptCapabilities?.image === true;
        }
        supportsImages = connection.images === true;
        const prompt = promptContent(run.prompt, run.images, supportsImages);
        const resumeError = "Antigravity could not load this native session. Start a new conversation.";
        const next = session.parse(sessionId ? await rpc.request("session/resume", { cwd, mcpServers: [], sessionId }).catch(error => {
          if (error instanceof AcpError && error.code === -32000) throw error;
          throw new Error(resumeError, { cause: error });
        }) : await rpc.request("session/new", { cwd, mcpServers: [] }));
        if (sessionId && next.sessionId !== sessionId) throw new Error(resumeError);
        if (!sessionId) await writeFile(marker(next.sessionId), "", { mode: 0o600 });
        sessionId = next.sessionId;
        connection.sessionId = sessionId;

        const requested = run.providerOptions;
        let configOptions = next.configOptions;
        for (const [id, value] of Object.entries({ mode: "default", model: run.model || requested.model, thought_level: requested.thinking })) {
          if (!value) continue;
          const current = configOption(configOptions, id);
          if (current?.currentValue === value) continue;
          if (!choices(current).some(item => item.value === value)) throw new Error(`Antigravity does not offer the requested ${id} option`);
          const result = await rpc.request("session/set_config_option", { sessionId, configId: id, value });
          configOptions = z.object({ configOptions: z.array(z.unknown()) }).parse(result).configOptions;
          if (configOption(configOptions, id)?.currentValue !== value) throw new Error(`Antigravity did not apply the requested ${id} option`);
        }
        if (cancelled || expired) throw new Error("Antigravity turn stopped before generation");
        prompting = acceptingFollowUps = true;
        const result = stopReason.parse(await rpc.request("session/prompt", { sessionId, prompt }, null));
        acceptingFollowUps = false;
        await Promise.allSettled(followUps);
        if (result.stopReason === "end_turn" && !cancelled) return { outcome: "finished", sessionId, error: null };
        retain = cancelled && !expired && result.stopReason === "cancelled";
        return { outcome: Date.now() >= deadline ? "timed_out" : "failed", sessionId,
          error: cancelled ? "Antigravity turn cancelled" : `Antigravity turn ended with ${redact(result.stopReason)}`,
          ...(retain ? { stopEvidence: "turn_cancelled" as const } : {}) };
      } catch (error) {
        const reason = cancelled ? "Antigravity turn cancelled" : error instanceof Error && !(error instanceof z.ZodError)
          ? redact(error.message) : "Invalid Antigravity ACP response";
        return { outcome: Date.now() >= deadline ? "timed_out" : error instanceof AcpError && error.code === -32000 ? "unavailable" : "failed",
          sessionId, error: reason };
      } finally {
        clearTimeout(deadlineTimer);
        prompting = acceptingFollowUps = false;
        bridge.revoke();
        connection.update = connection.ask = undefined;
        if (retain) {
          parked.set(run.sessionDir, connection);
          connection.idle = setTimeout(() => {
            if (parked.get(run.sessionDir) !== connection) return;
            parked.delete(run.sessionDir);
            void close(connection).catch(error => console.error(JSON.stringify({ component: "antigravity", event: "idle_close_failed", error: redact(String(error)) })));
          }, 120_000);
          connection.idle.unref();
        } else await close(connection);
      }
    })();
    deadlineTimer = deadline < Infinity ? setTimeout(() => {
      expired = true;
      void close(connection).catch(error => console.error(JSON.stringify({ component: "antigravity", event: "deadline_stop_failed", error: redact(String(error)) })));
    }, Math.min(2_147_483_647, Math.max(1, deadline - Date.now()))) : undefined;
    return { done, async inject(text: string, images?: Run["images"]) {
      if (!acceptingFollowUps || !sessionId || cancelled || Date.now() >= deadline) {
        throw new ProviderError("conflict", "Antigravity turn is inactive");
      }
      const request = rpc.request("session/prompt", { sessionId, prompt: promptContent(text, images, supportsImages) }, null);
      followUps.add(request);
      try {
        const result = stopReason.parse(await request);
        if (result.stopReason !== "end_turn" || cancelled) throw new ProviderError("conflict", "Antigravity follow-up did not complete");
      } finally { followUps.delete(request); }
    }, abort() {
      return aborting ??= (async () => {
        cancelled = true;
        bridge.revoke();
        if (!prompting || !sessionId) { await done; return; }
        try {
          rpc.cancel(sessionId);
          const confirmed = await Promise.race([done, delay(5000, undefined, { ref: false })]);
          if (!confirmed) throw new Error("Antigravity turn stop is unconfirmed");
        } catch (error) {
          console.error(JSON.stringify({ component: "antigravity", event: "acp_cancel_failed", error: redact(String(error)) }));
          throw new ProviderError("unknown", "Antigravity turn stop is unconfirmed");
        }
      })();
    } };
  }
  return { catalog, start, recoverStop, async closeIdle() {
    const connections = [...parked.values()];
    parked.clear();
    await Promise.all(connections.map(close));
  } };
}
