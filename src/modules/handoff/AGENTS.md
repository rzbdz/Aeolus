# Quota handoff

Transfer eligible architect work after confirmed exhaustion. Preserve
subject and run identity while changing the native session.

- Require enabled handoff and fresh evidence for the replacement. Exclude disabled adapters and executors.
- Never transfer on error text, temporary throttling, timeout or ambiguous delivery.
- Recheck cancellation and workspace ownership after asynchronous quota reads.
- Retain each native binding and its own delivery cursor. Apply the receiver's model settings and preserve questions, answers and review evidence once.
- Stop on a second exhaustion. Avoid promising exactly-once external effects.

## Verification

Run `node --test tests/handoff.test.ts tests/quota.test.ts`.
Test preflight and mid-run exhaustion, an unavailable target, cancellation
during lookup, resume on the new adapter and loop prevention.

See the [related guide](../../../docs/specs/06-execution-policy.md) and [repository rules](../../../AGENTS.md).
