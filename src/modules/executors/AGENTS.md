# Executor adapters

Resolve configured aliases and build launches for delegated tasks.
The parent owns review and the dispatcher owns workspace admission.

- Validate registered adapters and their options before launch.
- Keep command arguments structured. Treat task text as data.
- Pass only the delegated task and required context. Never interpret executor output as architect controls.
- Resume only a matching completed child of the same parent. Check the adapter fingerprint.
- Keep [Pi](pi/AGENTS.md) settings independent of console models.

## Verification

Run `node --test tests/executors.test.ts tests/native.test.ts tests/delegation.test.ts`.
Check unknown aliases, failed exits, cancellation and revision attempts
across parent or profile boundaries.

See the [related guide](../../../docs/guide/delegation.md) and [repository rules](../../../AGENTS.md).
