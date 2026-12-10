import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { chrona, ModelError, on, onDisconnect, type CallTarget } from "chrona";
import { mountProviderRuntime } from "../chrona-provider-kit/src";
import { createApplication } from "./application";
import { endpoints } from "./schema";

const configured = await readFile(join(chrona.paths.data, "antigravity-command"), "utf8").then(value => value.trim(), error => {
  if (error.code === "ENOENT") return undefined;
  throw error;
});
if (configured !== undefined && !isAbsolute(configured)) throw new Error("antigravity-command must contain an absolute executable path");
const app = await createApplication(chrona.paths.data, (target, args) => chrona.call(target as CallTarget, args), { command: configured });
mountProviderRuntime({
  sdk: { chrona, ModelError, onActivated: handler => on("activated", handler), onTool: handler => on("tool", handler), onDisconnect },
  component: "antigravity", endpoints, app,
});
