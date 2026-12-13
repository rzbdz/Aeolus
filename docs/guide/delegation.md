# Delegating project work

By default, the architect can carry out a request directly. Add assignments
when you want a particular command to handle a category of work. The
architect supplies the task and reviews the resulting report.

> [!IMPORTANT]
> Assignments are prompt instructions. Even when delegation is required,
> the architect retains its native tool permissions. Only configure commands
> you trust to run with your account's permissions.

## Register a command

Add the following top-level `executors` field to your
[configuration file](configuration.md). Keep any existing model and
architect settings. Replace the placeholder with an absolute executable
path. Put individual command arguments in `args`.

```json
{
  "executors": {
    "worker-a": {
      "command": "/absolute/path/to/tool",
      "args": []
    }
  }
}
```

The command runs in the subject directory. It must stay in the foreground,
read the task from stdin, write a nonempty report to stdout, and exit
successfully. Put the verification results near the end of the report.
See the [executor protocol](../specs/08-orchestration.md#executor-protocol)
for output limits.

## Assign a category

Create `delegation.yaml` beside `config.json`. The category below directs
source changes to the registered alias.

```yaml
requireDelegation: false
assignments:
  code:
    scope: Implement source changes and run the relevant tests
    executor: worker-a
```

With this policy, the architect may handle small, low-risk changes directly.
An explicit request to delegate still applies. Set `requireDelegation` to
`true` to instruct the architect to delegate even minor execution work.
That setting requires at least one assignment.

## Follow a handoff

Restart the daemon after changing the command registry. In the console,
send the project path and a task in the configured category. Use `Space f`
to follow the handoff or `./bin/aeolus status` to inspect the parent and
child runs.

The parent yields the workspace while the child runs. A successful child
returns a report for review. If an assignment is unavailable, the command
fails, or the architect repeats a task, check `Space n` for a question.
Inspect any changes before retrying.

Assignments are captured per run. Editing the YAML does not replace a
policy already attached to a run. Aeolus writes the generated instructions
under `$AEOLUS_HOME/instructions/<run-id>/` and leaves project instruction
files unchanged. See [execution policy](../specs/06-execution-policy.md)
for the fixed instructions and assignment validation rules.

## Inspect progress and review

Activity keeps one row per request. During a handoff it shows the current
child's status, category, and elapsed time. Open the subject, focus the
reader, and press Enter for parent IDs, executor aliases, failures, and
review history. A queued review has not started. A child records
`reviewStartedAt` when the dispatcher starts the architect's review attempt.
This marks the start of an attempt, not successful verification.
