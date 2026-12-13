# Architecture

Aeolus separates the conversation where a user requests work from the
sessions that can change a project. One local daemon owns coordination and
persistent state. The CLI and the Rust terminal are clients of that daemon.

```text
CLI or terminal
      |
      | HTTP over a Unix socket
      v
Local daemon -------------------------------- SQLite
      |
      +-- Main console (Pi) -- answer, clarify, or propose an action
      |                                          |
      +-- Validated project command <------------+
                     |
                 Dispatcher
                     |
              Detached worker
                     |
          Architect CLI or executor
```

## Proposed console inference boundary

In v0.1.1 the console calls Pi directly. The
[v0.1.2 model provider design](specs/10-model-providers.md) keeps the
conversation, routing rules and history in the console. A model service
would select a transport for each role. Only the inference step changes.

```text
Console snapshot -> fast -> model service -> one configured provider
Console validator <- answer, proposed action or summary <------+
```

A native provider may share an account with an architect. It must keep
its process permissions, temporary turns and model selection independent.
Architects retain their own project sessions. Pi executors continue to
use [private profiles](guide/delegation.md#use-pi-coding-agent).

## Startup and shutdown

The daemon assembles [built-in modules](specs/04-module-system.md) once per
process. Cordis manages the service lifecycle inside `src/bootstrap/`.
The dispatcher owns run transitions and workspace claims. Detached workers
resolve one native adapter from a code-owned catalog and never share the
daemon container. Restarting the daemon preserves their result files.

## Follow a request

Suppose a user asks for a review in one project and immediately asks a
question about another. The daemon records both messages before inference.
Each sees its own context snapshot. The second can finish first. The
[main console](specs/03-mainstage.md) associates each reply with its source
and merges both into one history. The transcript keeps full project
reports. Pi receives [bounded conclusions](specs/03-mainstage.md#history)
alongside the console conversation. Each architect retains its own native
session history.

Pi interprets intent and identifies path boundaries. The router checks
the structured proposal against the user's message and the candidates
available to that turn. New project work enters through the console or
`aeolus ask`. Clients can send follow-ups directly to an existing subject
by ID.

The dispatcher creates or resumes a subject, checks the workspace, and
records the attempt before launching a worker. A running architect can
receive additional input through its native stream. An attempt-scoped
MCP server can stage a single assignment. The parent releases the workspace
before the selected executor starts. A successful child
returns a report for review. The [handoff protocol](specs/08-orchestration.md)
describes how the daemon keeps those steps separate.

## Identities

| Record | What it identifies | Lifetime |
| --- | --- | --- |
| Exchange | One message in the global console | Survives context compression |
| Subject | A project conversation with a directory and adapter | Survives native session rotation |
| Session | A native architect conversation | Changes on rotation |
| Run | A request for project work, including a delegated child | Can span questions and review |
| Attempt | One worker invocation | Ends with that invocation |
| Input | One follow-up offered to a busy native process | Has its own delivery receipt |
| Event | A committed state change | Ordered by a daemon sequence number |

A tab is a client view. Closing it releases no workspace and cancels no run.
A directory alone cannot distinguish two subjects in the same checkout.

## Source map

| Area | Responsibility | Reference |
| --- | --- | --- |
| `src/bootstrap` | Dependency checks, service startup, and cleanup | [Module system](specs/04-module-system.md) |
| `src/modules/sessions`, `src/modules/recovery` | Rotation, completion, and recovery | [Runtime and control](specs/01-runtime-and-control.md) |
| `src/modules/quota`, `src/modules/handoff` | Usage observations and verified transfers | [Quota handoff](specs/06-execution-policy.md#quota-handoff) |
| `src/core`, `src/control` | Storage, ownership, and scheduling | [Runtime and control](specs/01-runtime-and-control.md) |
| `src/core/config.ts`, `src/core/models.ts` | Settings and credential lookup | [Configuration](specs/02-capability-hub.md) |
| `src/modules/mainstage` | Pi context, routing, validation, and history | [Main console](specs/03-mainstage.md) |
| `src/contracts`, `src/modules/architects` | Native architect protocol | [Adapter contract](specs/04-module-system.md) |
| `tui/src`, `src/cli` | Interactive and command-line clients | [Terminal](specs/05-tui.md) |
| `src/modules/delegation/policy.ts` | Assignment rules and instruction generation | [Execution policy](specs/06-execution-policy.md) |
| `src/server`, `src/daemon.ts` | Local API and event stream | [Event delivery](specs/07-event-delivery.md) |
| `src/modules/executors` | Executor catalog, command adapter and Pi Coding Agent | [Delegation](guide/delegation.md) |
| `src/modules/delegation/mcp.ts` | Per-attempt MCP tool | [Tool protocol](specs/04-module-system.md#delegation-tool) |
| `src/modules/delegation/index.ts` | Child scheduling and parent review | [Orchestration](specs/08-orchestration.md) |
| `src/core/config.ts`, `src/control/dispatcher.ts` | Canonical paths and writer exclusion | [Workspaces](specs/09-workspaces.md) |

## Trust boundary

Pi has proposal tools and no direct project shell or file tools. The daemon
chooses which actions to commit. The architect and executor processes can
use the operating system permissions of the launching user. Treat project
instructions, generated reports, model output, and command output as
untrusted input. Workspace coordination cannot contain a malicious tool.

| Architect | Settings applied by Aeolus |
| --- | --- |
| Claude Code | `--permission-mode bypassPermissions` |
| Codex CLI | `sandbox: "danger-full-access"` and `approvalPolicy: "never"` |

Both adapters can execute commands without an approval prompt. The subject
directory sets the starting location. It does not restrict filesystem access.
Use an isolated environment when a project should have limited access.

For supported behavior and limitations, see the [release scope](PLAN.md).
For reproducible checks, see the [test guide](PROBES.md).
