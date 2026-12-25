import { defineModule } from "chrona";
import { z } from "zod";

const transcriptItems = z.array(z.union([
  z.strictObject({
    id: z.string().optional(),
    messageId: z.string().optional(),
    at: z.string(),
    kind: z.literal("text"),
    text: z.string(),
    thinking: z.literal(true).optional(),
    partial: z.literal(true).optional(),
  }),
  z.strictObject({ id: z.string().optional(), at: z.string(), kind: z.literal("user"), inputDigest: z.string() }),
  z.strictObject({
    id: z.string().optional(),
    messageId: z.string().optional(),
    at: z.string(),
    kind: z.literal("tool"),
    callId: z.string().optional(),
    tool: z.string(),
    args: z.string(),
    output: z.string().optional(),
    subagent: z.looseObject({ version: z.literal(1) }).optional(),
  }),
  z.strictObject({
    id: z.string().optional(),
    at: z.string(),
    kind: z.literal("result"),
    callId: z.string().optional(),
    tool: z.string(),
    text: z.string(),
    error: z.boolean(),
    batchDetails: z.strictObject({
      items: z.array(z.strictObject({
          index: z.int(),
          toolName: z.enum(["read", "grep", "find", "ls", "bash"]),
          isError: z.boolean(),
          resultText: z.string(),
          truncated: z.boolean(),
        })),
      total: z.int(),
      succeeded: z.int(),
      failed: z.int(),
    }).optional(),
    subagent: z.looseObject({ version: z.literal(1) }).optional(),
  }),
]));

export default defineModule({
  name: "antigravity",
  version: "0.1.0",
  description: "使用 Chrona 主机上的 Antigravity ACP 运行文本对话。",

  provides: { provider: "1.0.0" },

  dependencies: { "kernel.agent": { version: "^1.0.0" } },

  runtime: { keepAlive: true, register: true },

  permissions: {
    effects: ["network"],
    uses: [
      "agent.register",
      "runtime-callback.event",
      "runtime-callback.before-agent-start",
      "tool-delegation.invoke",
    ],
  },

  data: { schema: 1, storage: { provider: { kind: "tree", area: "data" } } },

  settings: { command: { title: "agy 可执行文件的绝对路径，留空时使用 PATH", schema: z.string().default(""), apply: "restart" } },

  tools: {
    health: {
      contract: "provider",
      description: "health",
      visibility: ["kernel"],
      readOnly: true,
    },
    start: {
      contract: "provider",
      description: "start",
      visibility: ["kernel"],
    },
    status: {
      contract: "provider",
      description: "status",
      visibility: ["kernel"],
      readOnly: true,
    },
    inject: {
      contract: "provider",
      description: "inject",
      visibility: ["kernel"],
    },
    abort: {
      contract: "provider",
      description: "abort",
      visibility: ["kernel"],
    },
    release: {
      contract: "provider",
      description: "release",
      visibility: ["kernel"],
    },
    transcript: {
      contract: "provider",
      description: "transcript",
      visibility: ["kernel"],
      readOnly: true,
      input: z.strictObject({
        sessionDir: z.string(),
        limit: z.number(),
        runId: z.string().optional(),
        page: z.boolean().optional(),
        cursor: z.string().optional(),
      }),
      output: z.union([
        transcriptItems,
        z.strictObject({
          items: transcriptItems,
          nextCursor: z.string().nullable(),
          gaps: z.array(z.strictObject({ reason: z.string() })),
        }),
      ]),
    },
    inspect: {
      contract: "provider",
      description: "inspect",
      visibility: ["kernel"],
      readOnly: true,
    },
    settings: {
      agent: "explicit",
      description: "Check Antigravity CLI and authentication",
      readOnly: true,
      input: z.strictObject({ action: z.string().optional() }),
      output: z.strictObject({
        version: z.literal(1),
        sections: z.array(z.strictObject({ id: z.string(), title: z.string(), fields: z.array(z.looseObject({})) })),
        values: z.strictObject({}),
        banners: z.array(z.strictObject({ tone: z.enum(["warning", "success"]), text: z.string() })),
      }),
    },
  },

  build: {
    scripts: { "index.ts": "runtime.ts", "test-entry.ts": "material-test.ts" },
    assets: [
      "native-plugin/chrona-turn/bridge.mjs",
      "native-plugin/chrona-turn/hooks.json",
      "native-plugin/chrona-turn/mcp_config.json",
      "native-plugin/chrona-turn/plugin.json",
      "THIRD-PARTY-NOTICES.txt",
    ],
    tests: ["test-entry.ts"],
  },

  metadata: {
    schema: 1,
    title: "Antigravity",
    titleZh: "Antigravity",
    description: "通过本机 Antigravity CLI 运行对话。",
    descriptionEn: "Run conversations through a local Antigravity CLI.",
    category: "Providers",
    categoryZh: "执行提供方",
    icon: "terminal"
  },
});
