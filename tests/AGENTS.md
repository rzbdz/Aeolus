# Local regression tests

Keep the default Node suite deterministic and isolated. Root-level
*.test.ts files are selected by both test and coverage scripts.

- Use temporary homes, local sockets, synthetic settings and fixture responses. Isolate state before importing modules that capture paths.
- Reproduce the smallest failing sequence and assert externally visible results plus cleanup.
- Use controlled barriers for races. Test delivery, cancellation and restart at the boundary where evidence can be lost.
- Count model requests, writes and dispatches when checking duplicate effects.
- Preserve explicit skip reasons for missing host capabilities. Never silently fall back to a live client.
- Keep [live tests](live/AGENTS.md) outside default discovery.

## Verification

Run the focused file first. Inspect the case count, then run the shared
checks from the matrix. Verify fixture processes exit and temporary files
are removed even on failure.

See the [related guide](../docs/development/testing.md) and [repository rules](../AGENTS.md).
