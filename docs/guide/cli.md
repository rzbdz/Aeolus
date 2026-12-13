# Command-line guide

Run commands from the Aeolus source checkout. The interactive terminal
starts the daemon automatically. For command-line use, start it explicitly.

```sh
./bin/aeolus daemon start
./bin/aeolus daemon status
```

The second command reports the running daemon's health and startup version.
Use `./bin/aeolus status` for a snapshot of conversations and tasks. The
snapshot can include private prompts, directory names, and results.

## Start a subject

Choose a trusted, existing directory. Both Claude Code and Codex CLI can
[run commands and edit files](../ARCHITECTURE.md#trust-boundary) with
your account's permissions without asking first.

```sh
./bin/aeolus new "$HOME/projects/example" "Explain how the test suite starts"
./bin/aeolus status
```

The first command returns a JSON receipt. An example with shortened IDs
is shown below.

```json
{
  "subjectId": "a1b2c3",
  "runId": "d4e5f6"
}
```

A **subject** identifies a conversation. A **run** identifies a task in
that conversation. Set the shell variables below to the full IDs from
your own receipt. In a snapshot, look for `subjects[].id` and `runs[].id`.

```sh
SUBJECT_ID='replace-with-subject-id'
RUN_ID='replace-with-run-id'
```

## Continue or intervene

Choose the command that matches the current state. A receipt confirms
acceptance. Check `./bin/aeolus status` for completion.

| Goal | Command |
| --- | --- |
| Ask a follow-up in the same directory | `./bin/aeolus send "$SUBJECT_ID" "Which tests exercise that path?"` |
| Reply to a waiting run | `./bin/aeolus answer "$RUN_ID" "Use the smaller change"` |
| Request a fresh native session for future work | `./bin/aeolus rotate "$SUBJECT_ID"` |
| Request cancellation of a task | `./bin/aeolus cancel "$RUN_ID"` |

When a subject is busy, the architect CLI may accept a follow-up on its
existing input stream. If delivery is unclear, [check the recorded outcome](maintenance.md#recover-an-interrupted-request)
before sending another copy. Cancellation cannot undo completed edits.

## Ask the main console

With [a fast model configured](configuration.md#configure-the-main-console),
you can ask the console to route a request.

```sh
./bin/aeolus ask 'Explain the architecture of ~/projects/example'
./bin/aeolus status
```

Find the returned `exchangeId` in `exchanges[].id`. A reply may be a direct
answer, a clarification, or an acknowledgement of dispatch. A dispatched
task can keep running after the exchange finishes.

## Stop the daemon

Run `./bin/aeolus daemon stop` when work is idle. Detached workers can
survive daemon shutdown. To troubleshoot startup, run `./bin/aeolus daemon`
in the foreground. See the [local API](../specs/07-event-delivery.md) for
command receipts, snapshots, and event streaming.
