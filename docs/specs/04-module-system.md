# Architect adapter contract

Aeolus coordinates native coding tools. Each architect adapter translates
between the worker and a particular CLI. The CLI owns its model interaction,
project tools, session format, and handling of live input.

## Register an adapter

Implement `ArchitectAdapter` in `src/adapters/` and add it to the registry
in `src/control/harness.ts`. Registration is static. A configuration file
selects an adapter by ID and cannot load arbitrary implementation code.

- Use a unique ID. Registration rejects duplicates and invocation rejects an
  unknown ID.
- Declare `liveAppend` only when the process can accept further commands on
  the open stream. Declare `resume` only for tools that can reopen a native
  session. The registry rejects unsupported resume requests.
- Implement `open(spec)` to return the executable, argument vector, input
  encoder, line decoder, and cancellation signal. Keep per-invocation state
  out of the shared registry.

The worker writes the result of `input(id, prompt)` to stdin. For each output
line, `read(line)` returns an update or ignores an unrelated record.

| Update | Meaning |
| --- | --- |
| `receipt` | A command ID and its queued, started, completed, rejected, or unknown state |
| `progress` | Informational text for the activity view |
| `reply` | An outcome and any command IDs that can be attributed to it |

Keep ambiguous delivery explicit. A process exit alone cannot identify which
of several outstanding commands it completed. Check [recovery](01-runtime-and-control.md#recovery)
and [protocol tests](../PROBES.md) before enabling live input.

## Claude Code

The built-in `claude` adapter uses print mode, verbose stream JSON input and
output, and replayed user messages. A new session uses `--session-id` and a
follow-up uses `--resume`. The adapter can supply a model and append system
instructions for the current run. It uses `--permission-mode bypassPermissions`.
Run only in a trusted environment.

## Codex CLI

The `codex` adapter uses `codex app-server` over stdio. It opens or resumes
a native thread with approval policy `never` and sandbox `danger-full-access`.
The worker starts a turn and routes live input through `turn/steer` with
the expected turn ID. A matching steer response acknowledges acceptance.
The adapter also checks the user message ID before reporting completion.
An ambiguous delivery requires review. Only final agent messages can
request delegation or ask a question.

The CLI owns the thread ID. A mismatched resume fails before submission.
Changed delegation rules rotate the thread at the next run boundary.
Usage is the change in cumulative thread counters. Context occupancy uses
the last model request. Rotation clears the baseline.

## Shared response protocol

Ordinary result text ends a turn. For a question or a delegation, the
architect returns a single JSON object with one of these shapes.

```json
{"question":"Which compatibility target should I use?"}
```

```json
{"delegate":{"category":"code","task":"Fix the parser and verify the regression test."}}
```

An invalid control object is an error. The daemon resolves the category
against the run's [assignments](06-execution-policy.md). Recheck the native
stream format when upgrading the CLI.
