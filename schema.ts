import { z } from "zod";
import { agentInspectOutput, agentProviderRegisterInput, providerInspectInput, runtimeHealthSchema,
  runtimeStartSchema, runtimeTranscriptManifestSchema, runtimeTranscriptSchema } from "@chrona-org/provider-kit/contracts";
import { injectInput, operationId, remoteStatus } from "@chrona-org/provider-kit/transport/remote-protocol";

const operation = z.strictObject({ operationId });
const page = z.strictObject({ items: runtimeTranscriptSchema, nextCursor: z.string().nullable(), gaps: z.array(z.strictObject({ reason: z.string() })) });
export const transcriptManifestOutput = z.union([runtimeTranscriptManifestSchema, page.extend({ items: runtimeTranscriptManifestSchema })]);

export const endpoints = {
  health: { input: z.strictObject({}), output: runtimeHealthSchema, readOnly: true },
  start: { input: runtimeStartSchema.extend({ callbacks: z.uuid(), operationId }), output: operation },
  status: { input: operation, output: remoteStatus, readOnly: true },
  inject: { input: operation.extend({ ...injectInput.shape, images: runtimeStartSchema.shape.images }), output: z.strictObject({ accepted: z.literal(true) }) },
  abort: { input: operation, output: z.strictObject({ requested: z.literal(true) }) },
  release: { input: operation, output: z.strictObject({ released: z.literal(true) }) },
  transcript: { input: z.strictObject({ sessionDir: runtimeStartSchema.shape.sessionDir, limit: z.number().int().min(1).max(300),
    runId: operationId.optional(), page: z.literal(true).optional(), cursor: z.string().min(1).max(100).optional() }),
    output: z.union([runtimeTranscriptSchema, page]), readOnly: true },
  inspect: { input: providerInspectInput, output: agentInspectOutput, readOnly: true },
  settings: { input: z.strictObject({ action: z.literal("read").default("read") }),
    output: z.strictObject({ version: z.literal(1), sections: z.array(z.strictObject({ id: z.string(), title: z.string(), fields: z.array(z.looseObject({})) })).max(0), values: z.strictObject({}),
      banners: z.array(z.strictObject({ tone: z.enum(["warning", "success"]), text: z.string() })) }),
    description: "Check Antigravity CLI and authentication", visibility: "owner", readOnly: true, agentTool: false },
} as const;

export const registration = agentProviderRegisterInput.parse({ id: "antigravity", name: "Antigravity", protocolVersion: 1,
  capabilities: { conversation: true, completion: false, native: false, images: false, interactions: true, resume: true, liveTranscript: true },
  endpoints: { health: "health", start: "start", status: "status", inject: "inject", abort: "abort", release: "release", transcript: "transcript", inspect: "inspect" },
  inspections: [...["models", "environment", "directories"].map(query => ({ query, version: 1, scope: "provider" })),
    { query: "preview", version: 2, scope: "run" }],
  configuration: { tool: "settings" },
});
