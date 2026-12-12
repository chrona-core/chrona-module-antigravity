# Chrona Local Antigravity Provider

The standalone `antigravity` module uses `agy acp` on the Chrona host for streamed replies, model selection, session resumption, steering during a running turn, and interruption. Image input is available when the CLI advertises ACP image support. Models come from the signed-in ACP session, and reasoning effort options vary by model. Chrona displays Antigravity permission requests as single-choice prompts and returns the original option ID. Cancellation, timeout, or interruption dismisses the prompt.

Make `agy` and Node.js available on the Chrona service user's `PATH` and run `agy acp --login` as that user. You can also set the executable's absolute path in `antigravity-command` in the module's private data directory. Install and enable the release's `native-plugin/chrona-turn/` plugin version `1.0.0` in the same Antigravity profile. Use `agy plugin install /absolute/path/to/native-plugin/chrona-turn` for a manually managed service, or declare the plugin install and loading path in the service's Nix configuration. Verify the plugin is enabled with `agy plugin list --json`. The plugin supplies the current Run's tools and requests its system instructions before model invocation. Install and activate `dist/module/` through the Chrona app lifecycle, check CLI and plugin detection in Provider settings, and select Antigravity in a new Chat conversation.

Builds resolve the locked `@chrona` and `@chrona-org` packages through an npm-compatible registry. Type checking uses the Chrona SDK declarations under `.chrona/chrona/`, which Author provides in exported workspaces. Build and check the installable material with the commands below. Automated tests use a simulated ACP process and an isolated Chrona host.

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run build
bun test ./dist/module/test-entry.ts
```

When preparing a Git release for Store, run `bun run build --release`. The generated root material records the editable TypeScript, lockfile, build recipe and artifacts for the selected source revision.
