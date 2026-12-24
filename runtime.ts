import { isAbsolute } from "node:path";
import { chrona, ModelError, on, onDisconnect, type CallTarget } from "chrona";
import { storage } from "chrona/storage";
import { mountProviderRuntime } from "@chrona-org/provider-kit";
import { createApplication } from "./application";
import { endpoints } from "./schema";

let register: (() => Promise<Record<string, never>>) | undefined;
on("register", async ({ params }) => {
  if (register) return register();
  const command = String(params.command || "").trim();
  if (command && !isAbsolute(command)) throw new ModelError("invalid", "Expected an absolute agy path");
  const app = await createApplication(storage.resource("provider", "tree"),
    (target, args) => chrona.call(target as CallTarget, args), { command: command || undefined });
  mountProviderRuntime({
    sdk: { chrona, ModelError, onActivated(handler) { register = handler; }, onTool: handler => on("tool", handler), onDisconnect },
    component: "antigravity", endpoints, app,
  });
  return register!();
});
