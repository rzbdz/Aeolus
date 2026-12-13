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
| Isolated proofs of concept | [Both native candidates remain blocked](PROVIDER-EVALUATION.md). Live comparison is pending. |
| Service and contract | Added provider selection, independent cancellation, a shared deadline policy and usage counters. |
| Endpoint migration | Both console turns and compaction use the Pi provider. Legacy configuration remains valid. |
| Native adapters | No candidate has passed admission. Keep subscription routing disabled. |
| Compatibility and documentation | Test old and explicit endpoint settings, response validation, timeout, concurrent calls and service teardown. |

Reopen a native candidate only after its isolation and authorization
questions are resolved. Use the [evaluation plan](PROBES.md#console-provider-evaluation)
before enabling it.

## Possible extensions

Future work may improve recovery diagnostics and parallel
development in separate Git worktrees. Parallel handoff would need explicit
ownership, a recorded base revision, and an integration step that checks the
combined changes. See [workspace design](specs/09-workspaces.md).

A broader extension interface would need stable capability declarations and
clear access boundaries. These ideas have no assigned release date or
configuration keys.
