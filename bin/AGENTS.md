# Source launcher

Keep the executable entry point small. Argument handling belongs to
[the CLI](../src/cli/AGENTS.md).

- Preserve the executable bit and Node shebang.
- Resolve imports relative to the launcher. Do not change the caller's directory.
- Keep startup independent of personal shell aliases and global packages.

## Verification

Run `node --test tests/cli.test.ts`. Invoke the absolute path to bin/aeolus
with `--version` outside the checkout and check that no daemon starts.

See the [related guide](../docs/guide/cli.md) and [repository rules](../AGENTS.md).
