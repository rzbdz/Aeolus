# Service composition

Assemble the daemon graph in daemon.ts. Keep generic Cordis lifecycle
handling in services.ts and domain decisions in the owning service.

- Declare dependencies before opening resources. Reject malformed graphs early.
- Start consumers only after their dependencies are ready.
- Isolate optional failures. Roll back required startup failures in dependency-safe order.
- Dispose consumers before dependencies and close listeners on partial startup.
- Reflect disabled capabilities in the transport and terminal.

## Verification

Run `node probes/cordis.ts` and `node --test tests/modules.test.ts tests/cli.test.ts`.
Check disabled modules, delayed readiness, failure after resource acquisition
and shutdown during an active request.

See the [related guide](../../docs/specs/04-module-system.md) and [repository rules](../../AGENTS.md).
