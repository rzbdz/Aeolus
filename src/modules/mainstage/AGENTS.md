# Console exchanges

Own the single logical console, routing proposals, snapshots and compaction.
Project work starts through the dispatcher. A dispatch receipt can precede
the project's final result.

- Start independent branches without waiting for earlier inference. Merge once by exchange ID.
- Build history from preceding exchanges. Never invent a pending result or silently duplicate dependent work.
- Use the fast role. Keep the console independent of its launch directory.
- Let the model identify paths and intent. Validate proposed paths against user text and the filesystem. Avoid language-specific suffix lists.
- Require a standalone directory to release a pending project clarification. Exclude rejected replies from the instructions sent to an architect.
- Let the model relate follow-ups to recent subjects by meaning. Validate its choice against the snapshot. Keep unrelated titles, pending questions and external session metadata out of routing history.
- Route corrections about project results to the matching subject, including after completion. Keep status queries read-only and omit report bodies.
- Only a bound user reply or literal control command may answer an architect or authorize a decision. A model can propose the recipient.
- Bind console follow-ups to their original question even after other turns complete. Keep internal decision payloads out of inference.
- Retain full reports in the ledger. Pass bounded conclusions, direct replies and relevant references to inference.
- Keep title generation independent of routing. Use bounded visible evidence and discard late suggestions after a manual change.
- Share in-flight compaction. Advance the settled prefix and late-event cursor only on a valid summary and matching version.
- Mark interrupted inference on restart without silently resending it.

## Verification

Run `node --test tests/stage-daemon.test.ts tests/fork.test.ts tests/daemon.test.ts`.
Exercise reversed completion, a gap during compaction, a late report,
ambiguous follow-ups, adjacent path text and a restart. Inspect the next
model input as well as the visible transcript.

See the [related guide](../../../docs/specs/03-mainstage.md) and [repository rules](../../../AGENTS.md).
