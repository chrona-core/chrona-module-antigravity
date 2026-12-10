import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { stageModuleMaterial } from "../chrona-module-pi/dependencies";
import { providerManifest } from "../chrona-provider-kit/src/shell/manifest";
import { endpoints, transcriptManifestOutput } from "./schema";

export async function buildModule(directory: string) {
  await mkdir(directory, { recursive: true });
  const manifest = providerManifest({ name: "antigravity", description: "使用 Chrona 主机上的 Antigravity ACP 运行文本对话。",
    entry: "index.ts", activated: true, keepAlive: true, uses: ["agent.register", "runtime-callback.event"],
    effects: ["network"], data: { schema: 1 }, tests: ["test-entry.ts"] }, {
    ...endpoints, transcript: { ...endpoints.transcript, output: transcriptManifestOutput },
  });
  const bundle = await Bun.build({ entrypoints: [join(import.meta.dir, "runtime.ts"), join(import.meta.dir, "material-test.ts")],
    target: "bun", outdir: directory, minify: true, external: ["chrona"] });
  if (!bundle.success) throw new AggregateError(bundle.logs, "Antigravity module build failed");
  const [chronaLicense, zodLicense] = await Promise.all([
    readFile(join(import.meta.dir, "../Chrona/LICENSE"), "utf8"),
    readFile(join(import.meta.dir, "node_modules/zod/LICENSE"), "utf8"),
  ]);
  await Promise.all([
    copyFile(join(import.meta.dir, "meta.json"), join(directory, "meta.json")),
    writeFile(join(directory, "module.json"), JSON.stringify(manifest, null, 2) + "\n"),
    writeFile(join(directory, "index.ts"), 'import "./runtime.js";\n'),
    writeFile(join(directory, "test-entry.ts"), 'import "./material-test.js";\n'),
    writeFile(join(directory, "THIRD-PARTY-NOTICES.txt"), `Chrona

${chronaLicense.trimEnd()}

Zod

${zodLicense.trimEnd()}
`),
  ]);
  return stageModuleMaterial(directory, { artifacts: ["runtime.js", "material-test.js", "THIRD-PARTY-NOTICES.txt"],
    build: { commands: [], toolchain: `Bun ${Bun.version}`, target: "bun" } });
}

if (import.meta.main) {
  const release = process.argv[2] === "--release";
  const directory = resolve(release ? join(import.meta.dir, "dist/module") : process.argv[2] ?? join(import.meta.dir, "dist/module"));
  const material = await buildModule(directory);
  if (release) {
    const paths = ["chrona-material.json", ...material.source, ...material.artifacts.map(artifact => artifact.path)];
    await Promise.all(paths.filter(path => path !== "meta.json").map(path => copyFile(join(directory, path), join(import.meta.dir, path))));
  }
}
