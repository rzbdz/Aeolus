# Release scope

Aeolus v0.1 is a development release for a single local user on Linux.
The [architecture](ARCHITECTURE.md) describes the implementation. The
[test guide](PROBES.md) explains how to check a source build.

## What v0.1 covers

- One global conversation with overlapping turns, explicit project targets,
  and follow-ups tied to existing subjects.
- Private drafts for the console and each subject.
- A local daemon, durable history, detached workers, and a terminal client
  that can disconnect while work continues.
- Native Claude Code and Codex adapters with session resume and
  manual or automatic rotation at a safe boundary.
- Built-in modules for the console, quota tracking and delegation, with
  opt-in handoff after verified exhaustion.
- Serial MCP delegation to Pi Coding Agent or a foreground command. The
  architect can review a result and request another handoff.
- Independent project work where workspace keys do not conflict.

## Current limits

| Need | Current behavior |
| --- | --- |
| Change the architect during a task | The subject retains its adapter. Only [opt-in quota handoff](guide/configuration.md#automatic-quota-handoff) can change it after a confirmed limit. |
| Edit the same checkout in parallel | Aeolus serializes writers with overlapping workspace keys. |
| Run several delegated tasks for one parent | The parent hands off one task at a time. |
| Add a new architect | Implement and register an adapter in the source tree. |
| Recover an ambiguous external action | Check the process and project state before deciding whether to retry. |

## v0.1.2 development

The [provider contract](specs/10-model-providers.md) separates console
inference from project work. The following tracks have different outcomes.

| Step | Result |
| --- | --- |
| Authentication and billing review | Checked native login paths and reviewed subscription rules. |
| Isolated proofs of concept | [Local sandbox observations](PROVIDER-EVALUATION.md) cover both clients. |
| Service and contract | Provider selection, per-call cancellation, deadlines and aggregate usage. |
| Endpoint migration | Console turns and compaction use the same service. Legacy configuration remains valid. |
| Native adapters | Opt-in local client invocations with shared sign-in and disposable process state. |
| Compatibility and documentation | Check configuration, login failures, isolation, timeout, concurrent calls and teardown. |

A broader live comparison still requires [explicit approval](PROBES.md#console-provider-evaluation).

## Task continuity proposal

These phases describe the [proposed design](specs/11-task-continuity.md).
Each phase has an observable exit condition. The current release limits
above still apply.

| Phase | Scope | Evidence required before proceeding |
| --- | --- | --- |
| 0 | Probe Claude Code and Codex CLI with disposable sessions | Identify observable events, input acknowledgement, resume errors, compaction signals and available usage counters for each client. Record gaps. |
| 1 | Record subject work passively | Recover a partial turn after process loss. Distinguish reported conclusions, verified outcomes and unresolved operations without an extra model call. |
| 2 | Keep native bindings and delivery cursors | Restore independent bindings after restart. Resume by default and replace only the affected session on a confirmed rotation condition. |
| 3 | Build checkpoints and deltas locally | Reproduce the [four-stage trace](specs/11-task-continuity.md#four-stages-of-one-task), including the second return to Codex. Test missing receipts, evidence retrieval and interrupted writes. |
| 4 | Select by priority at safe boundaries | Demonstrate failover, non-preemptive failback, stable ties and repeated transfers using fresh evidence. Keep one writer. |
| 5 | Wait for quota and recover | Restart while waiting, cancel a pending wake-up and verify that a reset triggers a fresh check before any work starts. |

Use the [test matrix](development/testing.md). Keep local fixtures in CI.
Live provider comparisons require separate approval. Compare time to first
useful action, repeated work and reported input, cache and output usage
against the same task without a transfer. Record missing data as unknown.

## Possible extensions

Future work may improve recovery diagnostics and parallel
development in separate Git worktrees. Parallel handoff would need explicit
ownership, a recorded base revision, and an integration step that checks the
combined changes. See [workspace design](specs/09-workspaces.md).

A broader extension interface would need stable capability declarations and
clear access boundaries. These ideas have no assigned release date or
configuration keys.
