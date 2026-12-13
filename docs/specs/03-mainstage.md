# Main console

The main console holds one conversation across projects. It has no working
directory. Starting Aeolus inside a checkout does not select that checkout.
Use an absolute path or a path beginning with `~/` for new work. Quote paths
containing spaces. For example, ask `Review "~/projects/example app" for
startup failures`. After dispatch, use the subject ID to distinguish related
tasks in the same directory.

## Concurrent exchanges

1. The daemon records each incoming message as an exchange. Local controls
   can resolve a request without contacting a model.
2. For inference, a turn gets a private snapshot of available history,
   subject candidates, and outstanding questions. The Pi call uses the
   `fast` role with a 60-second timeout. It cannot read project files or run
   shell commands.
3. Pi can answer directly or propose one action. The router validates the
   proposal against the original text, the snapshot, and current state.
4. The daemon records the outcome against the source exchange. A slow first
   request does not block a second one. Each reply remains attached to its
   own request even if the second reply arrives first.

These temporary contexts do not create additional user sessions. Concurrent
turns cannot assume that the other turn has finished. A project result can
arrive after the console has already acknowledged dispatch.

## Routing rules

| Proposal | Required checks |
| --- | --- |
| `dispatch_to_subject` | Identify an existing subject or an explicit project path supplied by the user. Ask for clarification when several targets fit. |
| `answer_question` | Match a pending question and a reply from the user. Recheck the question before committing. |
| `cancel_run` | Resolve a cancellation request to an eligible run. |
| `subject_list`, `subject_detail`, `inbox_list` | Read state from the daemon and render the result locally. |

The router preserves the user's request. A generated paraphrase cannot
authorize a different action. A short decision such as `yes` is meaningful
only when the pending question is clear. A longer request beginning with
`OK` is not an approval. Use `answer QUESTION_ID TEXT` to disambiguate
questions. A clarification has one source exchange. Competing replies must
claim it transactionally, so two clients cannot dispatch the same original
request twice.

## History

The console transcript retains full replies. Inference and compaction use
the same smaller view of that transcript.

- Keep console requests, direct Pi replies, exchange state and routing IDs.
  Leave local menus, status tables and dispatch receipts in the UI.
- For a project result, keep the subject ID, run ID, state and an optional
  conclusion of at most 320 Unicode code points. A short reply can serve as
  its own conclusion. A long reply without a usable conclusion contributes
  only metadata. No extra model call is needed to process a result.
- Exclude intermediate replies, direct conversations inside a subject and
  native session histories. Resolve paths locally. Routing hints carry the
  focused ID, up to eight candidates and up to four relevant questions,
  each clipped to 240 UTF-16 code units.

The context compiler can summarize a settled prefix of the conversation.
It keeps recent exchanges and stops before unfinished work. Summary progress
and late project events are tracked separately so a late result can still
reach the next turn. Compaction changes the input to inference while the
original records remain in storage. An interrupted inference is surfaced
to the user without silently resending the request.

See [model settings](02-capability-hub.md) for the compression thresholds
and [orchestration](08-orchestration.md) for project follow-ups.
