# Testing Aeolus

Run these checks from the root of a [source checkout](guide/getting-started.md#build-from-source).
Use a disposable environment for integration tests. Tests create temporary
state, spawn processes, and exercise cancellation.

## TypeScript

```sh
pnpm typecheck
node probes/cordis.ts
pnpm test
pnpm test:coverage
```

The Cordis probe checks delayed dependency activation and cleanup order.
Module tests cover startup rollback, optional failure isolation, provider
selection, cancellation of probes, and recovery with delegation disabled.

The Node test suite uses temporary homes, local sockets, stub commands, and
in-memory or loopback model responses. The coverage command measures
TypeScript files under `src/`. It excludes the Rust client and the native
CLI probe. Coverage counts do not establish that every process interleaving
has been tested.

The console regression test completes ten concurrent requests with large
reports. It inspects the next model request for bounded conclusions and
checks that the original reports survive in the transcript. Separate tests
exercise the same boundary after a daemon restart and during compaction.

## Live fast-model routing

This optional suite sends synthetic prompts to the configured
[`models.fast` provider](guide/configuration.md#configure-the-main-console).
It can consume paid usage. Obtain explicit permission for each run. Never
run it in CI, as part of routine verification, or on the strength of a
previous approval.

After approval, run `pnpm test:fast --allow-live`. The command refuses to
load model settings without the flag. Both `pnpm test` and
`pnpm test:coverage` exclude the live suite.

The suite uses a temporary home, projects and database. It checks direct
answers, adjacent prose, quoted paths, separate tasks, follow-ups, missing
or misspelled directories, and status requests. It stops at the routing
plan before any architect or executor starts. Live model behavior can vary.
Reproduce failures with a local fixture when possible.

## Terminal

```sh
cargo fmt --manifest-path tui/Cargo.toml --check
cargo clippy --locked --manifest-path tui/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path tui/Cargo.toml
cargo build --locked --manifest-path tui/Cargo.toml
python3 tui/tests/terminal.py
python3 tui/tests/tmux.py
```

The Python tests require Linux and Python 3.11 or later. The last test also
requires tmux. Rebuild the debug binary before running them.

- Rust tests inspect rendered cells, selection boundaries, task ordering,
  inactive controls, timeouts, and transport errors.
- The terminal test drives the binary through a pseudoterminal. It checks
  native input, reconnects, draft restoration, and clipboard output. A
  substitute command checks tmux clipboard handling without writing to a
  user's clipboard.
- The pane test starts a separate tmux server on a temporary socket. It
  checks movement between three panes with each sidebar open and closed.

## Native MCP delegation

Install Claude Code or Codex CLI and Pi Coding Agent. The probes below
start the actual CLIs with temporary homes and loopback responses. They
verify MCP job IDs, a revision in the same private Pi session, workspace
release and two reviews. No console model is called.

```sh
node probes/delegation.ts claude
node probes/delegation.ts codex
```

For a paid test, obtain explicit approval, set `AEOLUS_PROBE_PI_DIR`
to a trusted Pi agent directory and append `--allow-live` to one of
these commands. The probe copies the profile's `settings.json`,
`models.json` and `auth.json` when available into temporary private
state. Use a self-contained profile. The probe does not load console
models or copy existing sessions. Pi edits a disposable project and
writes regression tests. The architect model remains on loopback.
The probe runs independent checks on the changes and verifies a marker
from the original session. These probes are outside the default test suite.

## Native CLI compatibility

Run `pnpm probe` with the Claude Code CLI on `PATH`. The probe starts the
installed executable with a temporary home and project, a placeholder key,
and a loopback model endpoint. It exercises the CLI protocol with controlled
model responses. It cannot establish how a live model will interpret a
request or whether an account has access to a service.

Check this path when upgrading the CLI. A write to stdin only proves that
the client attempted delivery. The probe observes native command IDs,
lifecycle records, and results, including follow-ups during a tool call.
Several inputs may share a result. It also exercises session resume and
checks that instruction injection leaves project rule files intact.

Run `node probes/codex.ts` with Codex CLI on `PATH` to verify a real thread
with live steering and resume against a local Responses API fixture. The
probe uses an isolated home and checks instruction injection and incremental
usage.

## Regression scenarios

| Scenario | Expected behavior |
| --- | --- |
| A later console request finishes first | Both replies remain linked to the right input. Compaction stops before unfinished work. |
| Two subjects share a checkout | A second writer waits. An ambiguous follow-up asks for a target. |
| Two clients answer the same clarification | Only one action claims the source request. |
| A worker loses its connection after a write | The daemon records uncertain delivery and avoids an automatic resend. |
| An architect delegates work in its own project | The parent yields the workspace. The child finishes before review starts. |
| The client exits during a run | Reopening shows the recorded result or outstanding question. |
| A session rotates | The subject retains its directory, and the next request includes a bounded handoff. |

## Reliability checks

Run `node --test tests/stage-daemon.test.ts tests/faults.test.ts` for
overlapping turns, a shared summary, delayed worker results, and repeated
rotation. The loopback tests count requests and inspect model inputs.
A failed provider request must not replay a turn. Session handoffs retain
user constraints and the most recent outcome before fitting earlier
evidence into the remaining space. These checks measure request behavior,
not real provider billing.
