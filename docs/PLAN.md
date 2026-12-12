# Release scope

Aeolus v0.1 is a development release for a single local user on Linux.
The [architecture](ARCHITECTURE.md) describes the implementation. The
[test guide](PROBES.md) explains how to check a source build.

## What v0.1 covers

- One global conversation with overlapping turns, explicit project targets,
  and follow-ups tied to existing subjects.
- A local daemon, durable history, detached workers, and a terminal client
  that can disconnect while work continues.
- A native architect adapter with session resume, input receipts, and
  manual or automatic rotation at a safe boundary.
- Optional serial delegation to a configured foreground command. The
  architect can review a result and request another handoff.
- Independent project work where workspace keys do not conflict.

## Current limits

| Need | Current behavior |
| --- | --- |
| Change the architect during a task | The subject retains its adapter. There is no live switching or automatic failover. |
| Edit the same checkout in parallel | Aeolus serializes writers with overlapping workspace keys. |
| Run several delegated tasks for one parent | The parent hands off one task at a time. |
| Add a new architect | Implement and register an adapter in the source tree. |
| Recover an ambiguous external action | Check the process and project state before deciding whether to retry. |
| Preserve unsent drafts across client restarts | Drafts remain in client memory only. |

## Possible extensions

Future work may improve recovery diagnostics, adapter selection, and parallel
development in separate Git worktrees. Parallel handoff would need explicit
ownership, a recorded base revision, and an integration step that checks the
combined changes. See [workspace design](specs/09-workspaces.md).

A broader extension interface would need stable capability declarations and
clear access boundaries. These ideas have no assigned release date or
configuration keys.
