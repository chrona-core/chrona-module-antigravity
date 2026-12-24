import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { access, cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { moduleContext } from "../Chrona/packages/kernel/src/modules/module-context";
import { buildGeneration } from "../Chrona/packages/kernel/src/modules/generation-store";
import { activateGeneration } from "../Chrona/packages/kernel/src/modules/module-generation";
import { createScriptSandbox } from "../Chrona/packages/host/src/runtime/script-sandbox";
import { testDb } from "../Chrona/packages/kernel/src/__testing__/test-db";
import { listAgentProviders, callProviderEndpoint, selectAgentProvider } from "../Chrona/packages/kernel/src/agent/agent-provider";
import { resolveExternalRelease } from "../Chrona/packages/kernel/src/modules/module-release";
import { snapshotModuleMaterial, storeVersionMaterial } from "../Chrona/packages/kernel/src/modules/module-artifacts";
import { moduleSupervisor } from "../Chrona/packages/kernel/src/modules/module-supervisor";
import { registerSystemModules } from "../Chrona/packages/kernel/src/system/system-modules";
import { registerLocalRuntime, startLocalProvider } from "../Chrona/packages/kernel/src/execution/local-runtime";
import { createProviderChannel, createProviderControl } from "../Chrona/packages/kernel/src/agent/provider-channel";
import { liveRuns } from "../Chrona/packages/kernel/src/execution/runs";
import type { Prisma } from "@chrona/db";
import type { StewardPorts } from "../Chrona/packages/kernel/src/ports";
import { agentProviderRegisterInput, runtimeEventSchema } from "@chrona-org/provider-kit/contracts";
import { buildProcessHelper } from "../Chrona/packages/process/scripts/build-helper";
import { createApplication } from "./application";
import { endpoints } from "./schema";

const sessionId = "antigravity-fixture-session";
const fixture = `#!${process.execPath}
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
if (process.argv[2] === "plugin") {
  console.log(JSON.stringify([{ name: "chrona-turn", enabled: true, version: "1.0.0", hooks: ["chrona-turn"], mcpServers: ["chrona"] }]));
  process.exit(0);
}
if (process.env.CHRONA_IPC_TOKEN || !process.argv.includes("--sandbox")) process.exit(9);
const sessionId = ${JSON.stringify(sessionId)};
const send = frame => console.log(JSON.stringify({ jsonrpc: "2.0", ...frame }));
const reply = (id, result) => send({ id, result });
const update = (sid, text) => send({ method: "session/update", params: { sessionId: sid,
  update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } });
const select = (id, currentValue, values) => ({ id, type: "select", currentValue, options: values.map(value => ({ value, name: value })) });
let configOptions = [select("mode", "auto", ["default", "auto"]), select("model", "fixture", ["fixture", "selected"]), select("thought_level", "high", ["low", "high"])];
let prompt, resume = false, waiting = false, cancelling = false;
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line);
  const { method, id, params } = frame;
  if (frame.jsonrpc !== "2.0") process.exit(10);
  if (method === "initialize") reply(id, { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true }, sessionCapabilities: { resume: {} }, _meta: { antigravity: { systemPrompt: { append: true } } } } });
  else if (method === "session/new" || method === "session/resume") {
    resume = method === "session/resume";
    if (resume && params.sessionId !== sessionId || params.cwd !== process.cwd() || params.mcpServers.length) process.exit(11);
    if (process.cwd().endsWith("workspaces") && !existsSync("logged-in")) send({ id, error: { code: -32000, message: "Authentication required" } });
    else if (resume && existsSync("native-session-missing")) send({ id, error: { code: -32602 } });
    else {
      if (params._meta) process.exit(12);
      cancelling = false;
      reply(id, { sessionId, configOptions });
    }
  } else if (method === "session/close") reply(id, {});
  else if (method === "session/set_config_option") {
    configOptions = configOptions.map(option => option.id === params.configId ? { ...option, currentValue: params.value } : option);
    reply(id, { configOptions });
  } else if (method === "session/prompt") {
    if (params.sessionId !== sessionId || configOptions.map(c => c.currentValue).join() !== "default,selected,low") process.exit(13);
    if (params.prompt[0].text === "Steer") {
      update(sessionId, " steered");
      reply(prompt, { stopReason: "end_turn" });
      reply(id, { stopReason: "end_turn" });
      continue;
    }
    if (params.prompt[0].text === "Wait to steer" && (params.prompt[1]?.type !== "image" || params.prompt[1].mimeType !== "image/png" || params.prompt[1].data !== "Zml4dHVyZQ==")) process.exit(16);
    prompt = id;
    update("another-session", "Ignored");
    update(sessionId, resume ? "Resumed" : "Started");
    waiting = params.prompt[0].text === "Wait";
    if (params.prompt[0].text === "Wait to steer") continue;
    if (params.prompt[0].text !== "No tool details") send({ method: "session/update", params: { sessionId, update: {
      sessionUpdate: "tool_call", toolCallId: "file-edit", title: "Edit notes.md", kind: "edit", locations: [{ path: "notes.md" }],
    } } });
    send({ id: "permission", method: "session/request_permission", params: { sessionId,
      toolCall: { toolCallId: "file-edit" },
      options: [ { optionId: "reject-once-7", name: "Reject once", kind: "reject_once" },
        { optionId: "allow-once-19", name: "Allow once", kind: "allow_once" } ] } });
  } else if (id === "permission") {
    const outcome = frame.result.outcome;
    if (cancelling) {
      if (outcome.outcome !== "cancelled") process.exit(18);
      update(sessionId, " cancelled");
      reply(prompt, { stopReason: "cancelled" });
      continue;
    }
    if (outcome.outcome === "selected" && outcome.optionId === "allow-once-19") update(sessionId, " allowed");
    else if (outcome.outcome === "selected" && outcome.optionId === "reject-once-7") update(sessionId, " denied");
    else if (outcome.outcome === "cancelled") update(sessionId, " turn");
    else process.exit(14);
    if (!waiting) reply(prompt, { stopReason: "end_turn" });
  } else if (method === "session/cancel") {
    if (params.sessionId !== sessionId || id !== undefined) process.exit(15);
    cancelling = true;
  } else process.exit(16);
}
`;

async function guardian(root: string) {
  const prebuilt = join(import.meta.dir, `../Chrona/packages/process/bin/${process.platform}-${process.arch}/chrona-process-guardian`);
  return access(prebuilt).then(() => prebuilt, () => buildProcessHelper(join(root, "guardian")));
}
async function observe<T>(read: () => Promise<T>, ready: (value: T) => boolean) {
  const end = Date.now() + 5000;
  do {
    const value = await read();
    if (ready(value)) return value;
    await Bun.sleep(15);
  } while (Date.now() < end);
  throw new Error("Antigravity state did not become observable");
}

test.skipIf(process.platform === "win32")("[AGY-001] [AGY-002] [AGY-003] [AGY-004] [AGY-005] registers, streams, resumes and interrupts pending ACP permissions", async () => {
  await using cleanup = new AsyncDisposableStack();
  const root = await realpath(await mkdtemp(join(import.meta.dir, ".app-test-")));
  cleanup.defer(() => rm(root, { recursive: true, force: true }));
  const data = join(root, "data"), command = join(root, "agy"), sessionDir = join(root, "session");
  const helperPath = await guardian(root);
  await writeFile(command, fixture, { mode: 0o700 });
  const registrations: ReturnType<typeof agentProviderRegisterInput.parse>[] = [], events: unknown[] = [];
  const pending = new Map<string, ReturnType<typeof Promise.withResolvers<{ decision: "cancel" }>>>();
  let holdPermission = false;
  let immediateAnswer: { decision: "cancel" } | { decision: "submit"; value: number } = { decision: "cancel" };
  const open = (executable = command) => createApplication(data, async (target, args) => {
    if (target === "agent.register") registrations.push(agentProviderRegisterInput.parse(args));
    else if (target === "runtime-callback.event") {
      const event = runtimeEventSchema.parse(args.event);
      events.push(event);
      if (event.kind === "question") {
        if (!holdPermission) return immediateAnswer;
        const answer = Promise.withResolvers<{ decision: "cancel" }>();
        pending.set(event.requestId, answer);
        return answer.promise;
      }
      if (event.kind === "interrupt") {
        pending.get(event.requestId)?.resolve({ decision: "cancel" });
        pending.delete(event.requestId);
      }
    }
    else throw new Error(`Unexpected call ${target}`);
  }, { command: executable, helperPath, home: root });
  let app = await open("");
  cleanup.defer(() => app.stop());
  expect(await app.handle("health", {})).toMatchObject({ available: false, error: expect.stringContaining("CLI") });
  await app.stop();
  app = await open();
  expect(await app.handle("health", {})).toMatchObject({ available: false, error: expect.stringContaining("agy acp --login") });
  await app.stop();
  app = await open();
  await writeFile(join(data, "workspaces", "logged-in"), "");
  await app.activate();
  expect(registrations).toMatchObject([{ id: "antigravity", capabilities: { images: true } }]);
  expect(await app.handle("health", {})).toMatchObject({ available: true });
  expect(await app.handle("inspect", { query: "models", version: 1 })).toMatchObject({ data: { defaultModel: "fixture", models: [
    { id: "fixture", effort: { options: ["low", "high"], default: "high" } }, { id: "selected", effort: null },
  ] } });
  const start = async (prompt: string, resume: string | null, dir = sessionDir, deadline: string | null = null) => {
    const operationId = randomUUID();
    const request = { operationId, callbacks: randomUUID(), runId: operationId, lane: "foreground", cwd: root, sessionDir: dir,
      sessionId: resume, resources: "configured", deadline, prompt, systemPrompt: "A system instruction", model: "selected",
      providerOptions: { thinking: "low" },
      ...(prompt === "Wait to steer" ? { images: [{ mime: "image/png", base64: "Zml4dHVyZQ==" }] } : {}) };
    expect(await app.handle("start", request)).toEqual({ operationId });
    expect(await app.handle("start", request)).toEqual({ operationId });
    await expect(app.handle("start", { ...request, prompt: "Different" })).rejects.toThrow("digest changed");
    return operationId;
  };
  const status = async (operationId: string) => endpoints.status.output.parse(await app.handle("status", { operationId }));
  const settled = (id: string) => observe(() => status(id), state => state.outcome !== null);
  const first = await start("Start", null);
  expect((await settled(first)).outcome).toMatchObject({ outcome: "finished", sessionId });
  expect(events).toContainEqual(expect.objectContaining({ kind: "settled", operationId: first }));
  const firstSettlement = events.findIndex(event => runtimeEventSchema.parse(event).kind === "settled");
  expect(events.slice(0, firstSettlement)).toContainEqual(expect.objectContaining({ kind: "output", value: {
    sequence: 1, from: 0, text: expect.stringMatching(/^Started /),
  } }));
  immediateAnswer = { decision: "submit", value: 0 };
  const unknown = await start("No tool details", null, join(root, "unknown-tool"));
  expect((await settled(unknown)).outcome).toMatchObject({ outcome: "finished", sessionId });
  expect(events).toContainEqual(expect.objectContaining({ kind: "question", value: expect.objectContaining({ message: "Tool call file-edit" }) }));
  expect(await app.handle("transcript", { sessionDir: join(root, "unknown-tool"), limit: 1 })).toMatchObject([{ text: "Started denied" }]);
  await app.stop();
  app = await open();
  expect(await app.handle("transcript", { sessionDir, limit: 1, page: true })).toMatchObject({ items: [{ text: "Started turn" }] });
  holdPermission = true;
  const resumed = await start("Wait", sessionId);
  const live = () => app.handle("transcript", { sessionDir, runId: resumed, limit: 1 }) as Promise<{ text: string; partial?: true }[]>;
  const requestId = await observe(async () => pending.keys().next().value, value => !!value);
  expect(await live()).toMatchObject([{ text: "Resumed", partial: true }]);
  expect(await app.handle("abort", { operationId: resumed })).toEqual({ requested: true });
  expect((await settled(resumed)).outcome).toMatchObject({ outcome: "failed", sessionId, error: "Antigravity turn cancelled", stopEvidence: "turn_cancelled" });
  expect(events).toContainEqual({ kind: "interrupt", requestId });
  expect(pending.size).toBe(0);
  expect(await app.handle("transcript", { sessionDir, limit: 1 })).toMatchObject([{ text: expect.stringContaining("Resumed cancelled") }]);
  expect(await app.handle("release", { operationId: resumed })).toEqual({ released: true });
  expect((await settled(await start("Start", sessionId, join(root, "other-session")))).outcome)
    .toMatchObject({ outcome: "failed", error: expect.stringContaining("does not belong") });
  const steered = await start("Wait to steer", sessionId);
  await observe(() => app.handle("transcript", { sessionDir, runId: steered, limit: 1 }), items => Array.isArray(items) && items.some(item => item.kind === "text" && item.partial));
  expect(await app.handle("inject", { operationId: steered, message: "Steer" })).toEqual({ accepted: true });
  expect((await settled(steered)).outcome).toMatchObject({ outcome: "finished" });
  expect(await app.handle("transcript", { sessionDir, limit: 1 })).toMatchObject([{ text: "Resumed steered" }]);
  const timed = await start("Wait", sessionId, sessionDir, new Date(Date.now() + 750).toISOString());
  expect((await settled(timed)).outcome).toMatchObject({ outcome: "timed_out" });
  expect(pending.size).toBe(0);
  await writeFile(join(root, "native-session-missing"), "");
  expect((await settled(await start("Resume missing session", sessionId))).outcome)
    .toMatchObject({ outcome: "failed", error: expect.stringContaining("Start a new conversation") });
}, 20_000);

test.skipIf(process.platform === "win32")("[AGY-001] [AGY-002] [AGY-004] built module registers and relays a Chrona selection to ACP", async () => {
  await using cleanup = new AsyncDisposableStack();
  const root = await realpath(await mkdtemp(join(import.meta.dir, ".host-test-")));
  cleanup.defer(() => rm(root, { recursive: true, force: true }));
  const dataDir = join(root, "data"), resources = resolve(import.meta.dir, "../release"), material = join(resources, "antigravity");
  const helper = await guardian(root);
  const command = join(root, "antigravity");
  await writeFile(command, fixture.replace('!existsSync("logged-in")', 'false'), { mode: 0o700 });
  await mkdir(dataDir);
  const db = testDb({ injectedAgent: false });
  const database = (await db.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list")).find(item => item.name === "main")!.file;
  cleanup.defer(async () => { await db.$disconnect(); await rm(dirname(database), { recursive: true, force: true }); });
  const workspace = await db.workspace.create({ data: { name: "Antigravity test" } });
  const sdk = resolve(import.meta.dir, "../Chrona/packages/app-sdk");
  const sandbox = createScriptSandbox({ dataDir, moduleSdk: sdk, processHelper: helper });
  const ports: StewardPorts = { db, dataDir, publicUrl: null, now: () => new Date(), moduleExternalResources: resources,
    moduleSdk: sdk, sandbox: { ...sandbox.health, ...sandbox } };
  registerSystemModules();
  registerLocalRuntime();
  const release = await resolveExternalRelease(ports, "antigravity");
  const platformDir = join(dataDir, "platform");
  await storeVersionMaterial(platformDir, await snapshotModuleMaterial(resources, "antigravity", { verifyTree: true }));
  await cp(material, join(platformDir, "store", release.hash), { recursive: true });
  const module = await db.module.create({ data: { workspaceId: workspace.id, name: "antigravity", status: "paused", dataSchema: release.manifest.data.schema } });
  await db.moduleVersion.create({ data: { moduleId: module.id, hash: release.hash, source: "external", manifest: release.manifest, status: "approved", intent: {}, report: {} } });
  const context = moduleContext(ports, workspace.id);
  const modules = { antigravity: { settings: { command } } };
  const target = await buildGeneration(context, { sources: {
    "chrona.config.ts": "export const systemConfig = " + JSON.stringify({ modules }) + ";",
  } }, { antigravity: release.hash });
  await activateGeneration(context, target.id);
  const supervisor = moduleSupervisor(ports);
  cleanup.defer(() => supervisor.stop());
  await supervisor.start();
  const catalog = await observe(() => listAgentProviders(ports, workspace.id, { id: "antigravity" }), result => result.items[0]?.available === true);
  expect(catalog.items[0]).toMatchObject({ id: "antigravity", moduleId: module.id, available: true });
  const binding = await selectAgentProvider(ports, workspace.id, "antigravity");
  expect(await callProviderEndpoint(ports, workspace.id, binding, "inspect", { query: "models", version: 1, args: {} }))
    .toMatchObject({ data: { defaultModel: "fixture" } });

  const token = randomUUID(), deadline = new Date(Date.now() + 10_000), sessionDir = join(root, "sessions");
  const owner = await db.agentContext.create({ data: { workspaceId: workspace.id, ownerId: "owner", moduleId: module.id, hash: release.hash } });
  const run = await db.run.create({ data: { id: randomUUID(), workspaceId: workspace.id, lane: "foreground", trigger: "message",
    status: "running", sessionId: owner.id, provider: "antigravity", tokenHash: createHash("sha256").update(token).digest("hex"), cwd: root, prompt: "Fixture",
    deadlineAt: deadline, leaseUntil: deadline } });
  await db.agentRunProvider.create({ data: { runId: run.id, providerId: binding.providerId, moduleId: binding.moduleId, hash: binding.hash,
    revision: binding.revision, declaration: binding.declaration as Prisma.InputJsonValue, providerOptions: { thinking: "low" }, kind: "conversation" } });
  const channel = createProviderChannel(ports, run);
  cleanup.defer(() => channel.close());
  const handle = await startLocalProvider(ports, workspace.id, { runId: run.id, token, cwd: root, sessionDir, sessionId: null,
    lane: "foreground", prompt: "Fixture", systemPrompt: "A system instruction", model: "selected", resources: "configured", deadline, events: channel.events });
  liveRuns.set(run.id, handle);
  cleanup.defer(() => { liveRuns.delete(run.id); });
  const control = createProviderControl(ports, workspace.id);
  const pending = await observe(async () => (await control.list(undefined, [run.id]))[0]?.interactions[0], item => item?.status === "pending");
  expect(pending?.question).toMatchObject({ method: "select", message: expect.stringContaining("Edit notes.md"), options: ["Reject once", "Allow once"] });
  expect(await control.answer(pending!.id, { decision: "submit", value: 1 })).toEqual({ ok: true });
  expect(await handle.done).toMatchObject({ outcome: "finished", sessionId });
  expect(await callProviderEndpoint(ports, workspace.id, binding, "transcript", { sessionDir, limit: 1, page: true }))
    .toMatchObject({ items: [{ text: "Started allowed" }] });
}, 20_000);
