import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { providerModelsV1, type ProviderEvents } from "@chrona/contracts/steward";
import { processCapability } from "@chrona/process";
import { z } from "zod";
import { digestOf, ProviderError, redact, type RemoteOutcome } from "../chrona-provider-kit/src";
import { localContext, localProcessLauncher } from "../chrona-provider-kit/src/transport/local";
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

type Run = z.infer<typeof endpoints.start.input>;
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
  const args = ["acp", "--sandbox", "--disable-telemetry", "--include-default-customizations=false"];
  const initialize = async (rpc: ReturnType<typeof connectAcp>) => init.parse(await rpc.request("initialize", {
    protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "chrona", version: "1" },
  }));

  async function catalog(): Promise<{ models: Catalog; images: boolean }> {
    if (!command) throw new Error("Antigravity CLI (agy) was not found on the Chrona host.");
    const capability = processCapability(options);
    if (!capability.available) throw new Error(capability.reason ?? "Process supervision unavailable");
    await access(command, constants.X_OK);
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

  async function start(run: Run, beforeLaunch: () => void, onText: (text: string) => void, ask: ProviderEvents["question"]) {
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
    const launcher = localProcessLauncher(receipts, run.operationId);
    let prompting = false;
    let supportsImages = false;
    let cancelled = false;
    let acceptingFollowUps = false;
    const followUps = new Set<Promise<unknown>>();
    const toolCalls = new Map<string, z.infer<typeof toolCallDetails>>();
    let aborting: Promise<void> | undefined;
    beforeLaunch();
    const rpc = connectAcp(launcher.launch(command, args, { ...options, cwd,
      ...(deadline < Infinity ? { timeoutMs: Math.min(2_147_483_647, Math.max(1, deadline - Date.now())) } : {}),
    }), raw => {
      const event = textUpdate.safeParse(raw);
      if (!prompting) return;
      if (event.success && event.data.sessionId === sessionId) onText(event.data.update.content.text);
      const update = toolUpdate.safeParse(raw);
      if (update.success && update.data.sessionId === sessionId) {
        const { sessionUpdate: _, ...fields } = update.data.update;
        const previous = toolCalls.get(fields.toolCallId);
        if (!previous && toolCalls.size >= 100) toolCalls.delete(toolCalls.keys().next().value!);
        toolCalls.set(fields.toolCallId, mergeToolCall(previous, fields));
      }
    }, async (raw, signal) => {
      const request = permissionRequest.safeParse(raw);
      if (!prompting || !request.success || request.data.sessionId !== sessionId || Date.now() >= deadline) return { outcome: "cancelled" };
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
    });

    const done = (async (): Promise<RemoteOutcome> => {
      try {
        const capabilities = (await initialize(rpc)).agentCapabilities;
        supportsImages = capabilities.promptCapabilities?.image === true;
        const prompt = promptContent(run.prompt, run.images, supportsImages);
        if (run.systemPrompt && !capabilities._meta?.antigravity.systemPrompt.append) {
          throw new Error("This Antigravity CLI version does not support Chrona system instructions");
        }
        const next = session.parse(await rpc.request(sessionId ? "session/resume" : "session/new", {
          cwd, mcpServers: [], ...(sessionId ? { sessionId } : {}),
          ...(run.systemPrompt ? { _meta: { antigravity: { systemPrompt: { append: run.systemPrompt } } } } : {}),
        }));
        if (sessionId && next.sessionId !== sessionId) throw new Error("Antigravity resumed a different session");
        if (!sessionId) await writeFile(marker(next.sessionId), "", { mode: 0o600 });
        sessionId = next.sessionId;

        const requested = runOptions.parse(run.providerOptions ?? {});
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
        if (cancelled) throw new Error("Antigravity turn cancelled before generation");
        prompting = acceptingFollowUps = true;
        const result = stopReason.parse(await rpc.request("session/prompt", { sessionId, prompt }, null));
        acceptingFollowUps = false;
        await Promise.allSettled(followUps);
        if (result.stopReason === "end_turn" && !cancelled) return { outcome: "finished", sessionId, error: null };
        return { outcome: Date.now() >= deadline ? "timed_out" : "failed", sessionId,
          error: cancelled ? "Antigravity turn cancelled" : `Antigravity turn ended with ${redact(result.stopReason)}` };
      } catch (error) {
        const reason = cancelled ? "Antigravity turn cancelled" : error instanceof Error && !(error instanceof z.ZodError)
          ? redact(error.message) : "Invalid Antigravity ACP response";
        return { outcome: Date.now() >= deadline ? "timed_out" : error instanceof AcpError && error.code === -32000 ? "unavailable" : "failed",
          sessionId, error: reason };
      } finally {
        prompting = acceptingFollowUps = false;
        await rpc.stop();
      }
    })();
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
        if (prompting && sessionId) {
          try { rpc.cancel(sessionId); }
          catch (error) { console.error(JSON.stringify({ component: "antigravity", event: "acp_cancel_failed", error: redact(String(error)) })); }
          const grace = new AbortController();
          try { await Promise.race([done, delay(2000, undefined, { signal: grace.signal, ref: false })]); }
          finally { grace.abort(); await rpc.stop(); }
        } else await rpc.stop();
      })();
    } };
  }
  return { catalog, start, recoverStop };
}
