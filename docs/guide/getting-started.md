# Getting started

Build Aeolus on Linux and use Claude Code or Codex CLI to inspect a project.
You can leave the main console model unconfigured.

> [!WARNING]
> Aeolus runs Claude Code with `bypassPermissions` and Codex CLI with
> `danger-full-access` and approval policy `never`. Both can run commands
> and modify files accessible to your account without asking first.
> Choose a trusted checkout. A request to inspect files does not enforce
> [read-only access](../ARCHITECTURE.md#trust-boundary).

## Build from source

Start in the Aeolus repository root, where `bin/aeolus`, `package.json`,
and `tui/` are present. Install Git, Node.js 24.12 or later, pnpm, and a
Rust toolchain that supports the 2024 edition. Sign in to your chosen CLI and make sure
its executable is on your `PATH`. Aeolus defaults to `claude`. To use
`codex`, [configure the architect](configuration.md#configure-the-architect)
before starting Aeolus.

```sh
pnpm install --frozen-lockfile
cargo build --locked --manifest-path tui/Cargo.toml
./bin/aeolus --version
./bin/aeolus
```

The last command starts the local daemon if necessary and opens the
terminal in NORMAL mode. If you see **Console disabled**, you can still
start a project directly. [Configure a fast model](configuration.md) to
enable conversation and routing from the main console.

## Start a project conversation

Aeolus calls a conversation tied to a project directory a **subject**.
The main console has no working directory, so launching Aeolus from a
checkout does not select that project.

1. Press `N` to open the directory prompt. Press `i`, enter an existing
   directory such as `~/projects/example`, and press Enter.
2. Press `i` again and type `Which command runs the tests, and where is it
   defined?` Press Enter to submit the request.
3. Press `p` to pin the preview. Press `H` to return to the console and
   `L` to return to the pinned conversation.
4. Once the reply arrives, press `i` and ask `Which tests cover startup?`
   The subject retains its directory and conversation.

Press `Space f` to inspect activity. Press `Space n` to see questions that
need a reply. Press the keys in sequence.

## Return to your work

Press Ctrl+C to quit. The daemon keeps accepted work running. Aeolus saves
[unsent drafts](terminal.md#manage-a-subject) locally and restores them
when you reopen the same editor. It never submits them automatically.

Launch `./bin/aeolus` again and press `Space e`. On wide screens, press
Ctrl+H to focus the subject tree. Select a subject with `j` or `k`, then
press Enter to open its history.

Continue with [terminal navigation](terminal.md), use the
[command line](cli.md) to submit work directly, or learn how to
[inspect an interrupted request](maintenance.md#recover-an-interrupted-request).
