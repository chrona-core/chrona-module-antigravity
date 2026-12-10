# Chrona Local Antigravity Provider

The standalone `antigravity` module uses `agy acp` on the Chrona host for streamed replies, model selection, session resumption, steering during a running turn, and interruption. Image input is available when the CLI advertises ACP image support. Models come from the signed-in ACP session, and reasoning effort options vary by model. Chrona displays Antigravity permission requests as single-choice prompts and returns the original option ID. Cancellation, timeout, or interruption dismisses the prompt.

Make `agy` available on the Chrona service user's `PATH` and run `agy acp --login` as that user. You can also set the executable's absolute path in `antigravity-command` in the module's private data directory. Install and activate `dist/module/` through the Chrona app lifecycle, check CLI detection in Provider settings, and select Antigravity in a new Chat conversation.

Development requires sibling checkouts of `Chrona`, `chrona-provider-kit`, and `chrona-module-pi`. Build and check the installable material with the commands below. Automated tests use a simulated ACP process and an isolated Chrona host.

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run build
bun test ./dist/module/test-entry.ts
```

When preparing a Git release for Store, run `bun run build --release`. Commit the generated root material, including its manifest and checksums, with the source revision used for the build. Store owners need a read-only credential for this private repository.
