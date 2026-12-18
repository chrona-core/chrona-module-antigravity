import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stageModuleMaterial } from "@chrona-org/provider-kit/shell/module-material";
import { providerManifest } from "@chrona-org/provider-kit/shell/manifest";
import { stageNativePlugin } from "@chrona-org/provider-kit/shell/native-plugin-material";
import { endpoints, transcriptManifestOutput } from "./schema";

export async function buildModule(output: string) {
  const directory = resolve(output);
  await mkdir(directory, { recursive: true });
  const base = providerManifest({ name: "antigravity", description: "使用 Chrona 主机上的 Antigravity ACP 运行文本对话。",
    entry: "index.ts", activated: true, keepAlive: true, uses: ["agent.register", "runtime-callback.event", "runtime-callback.before-agent-start", "tool-delegation.invoke"],
    effects: ["network"], data: { schema: 1 }, tests: ["test-entry.ts"] }, {
    ...endpoints, transcript: { ...endpoints.transcript, output: transcriptManifestOutput },
  });
  const manifest = { manifestVersion: 1, version: "0.1.0", provides: { provider: "1.0.0" }, requires: { "kernel.agent": "^1.0.0" },
    ...base, tools: base.tools.map(tool => tool.visibility.includes("kernel") || tool.visibility.includes("modules")
      ? { ...tool, contract: "provider" } : tool) };
  const bundle = await Bun.build({ entrypoints: [join(import.meta.dir, "runtime.ts"), join(import.meta.dir, "material-test.ts")],
    target: "bun", outdir: directory, minify: true, external: ["chrona"] });
  if (!bundle.success) throw new AggregateError(bundle.logs, "Antigravity module build failed");
  const [chronaLicense, kitLicense, zodLicense] = await Promise.all([
    readFile(fileURLToPath(import.meta.resolve("@chrona-org/provider-kit/contracts/LICENSE")), "utf8"),
    readFile(fileURLToPath(import.meta.resolve("@chrona-org/provider-kit/LICENSE")), "utf8"),
    readFile(join(import.meta.dir, "node_modules/zod/LICENSE"), "utf8"),
  ]);
  await Promise.all([
    stageNativePlugin(directory, "antigravity"),
    ...(!process.env.CHRONA_BUILD_SOURCE_COMMIT ? [writeFile(join(directory, "module.json"), JSON.stringify(manifest, null, 2) + "\n")] : []),
    writeFile(join(directory, "THIRD-PARTY-NOTICES.txt"), `Chrona

${chronaLicense.trimEnd()}

Chrona Provider Kit

${kitLicense.trimEnd()}

Zod

${zodLicense.trimEnd()}
`),
  ]);
  return stageModuleMaterial(directory, { sourceDirectory: import.meta.dir,
    source: ["README.md", "acp.ts", "application.ts", "build.ts", "bun.lock", "docs/behavior-spec.md", "driver.ts", "index.ts", "material-test.ts", "meta.json", "module.json", "package.json", "runtime.ts", "schema.ts", "test-entry.ts", "tsconfig.json"],
    artifacts: ["runtime.js", "material-test.js", "THIRD-PARTY-NOTICES.txt", "native-plugin"],
    build: { commands: ["bun run build --release"], toolchain: `Bun ${Bun.version}`, target: "bun" } });
}

if (import.meta.main) {
  await buildModule(process.argv[2] === "--release" ? import.meta.dir : process.argv[2] ?? join(import.meta.dir, "dist/module"));
}
