# Aeolus

**A Linux terminal workspace for coordinating coding agents across projects.**

[Getting started](docs/guide/getting-started.md) · [Configuration](docs/guide/configuration.md) · [Architecture](docs/ARCHITECTURE.md) · [Release scope](docs/PLAN.md)

Aeolus brings project conversations into one console. Ask an agent to trace
a failing test in one repository, start a review in another, and return to
either conversation when it needs your input. A local daemon keeps work
running when you close the terminal.

## How it works

- **One console, multiple projects.** Send overlapping requests and follow
  each reply in context. Each project conversation keeps its own directory,
  history, and native agent session.
- **Coordinated execution.** Independent workspaces can run concurrently.
  Aeolus serializes writers in overlapping workspaces, including separate
  directories in the same Git checkout.
- **Optional delegation.** The architect can work directly or hand a task
  to a configured command, then review its report before continuing.
- **Persistent history.** Reconnect to inspect progress, answer pending
  questions, or resume a conversation after its native session rotates.

Aeolus is in development for single-user Linux environments. The current
architect adapter uses Claude Code. An optional Pi-powered console handles
questions and routing. You can start project work directly without
configuring a console model.

> [!WARNING]
> The Claude Code adapter uses `bypassPermissions`. Agents can run commands
> and edit files with your account's permissions. Use trusted environments
> and review the [trust boundary](docs/ARCHITECTURE.md#trust-boundary).

## User guide

| Guide | Topics |
| --- | --- |
| [Getting started](docs/guide/getting-started.md) | Build from source and start your first project conversation |
| [Configuration](docs/guide/configuration.md) | Configure models, credentials, and local storage |
| [Terminal](docs/guide/terminal.md) | Navigate subjects, pin tabs, and copy text |
| [Command line](docs/guide/cli.md) | Submit tasks, inspect runs, and manage the daemon |
| [Delegation](docs/guide/delegation.md) | Register commands and assign categories of work |
| [Updates and recovery](docs/guide/maintenance.md) | Check versions, update a checkout, and recover interrupted work |

## Development

The [architecture overview](docs/ARCHITECTURE.md) traces a request through
the system and links to the component specifications. See the
[release scope](docs/PLAN.md) for current limitations and the
[testing guide](docs/PROBES.md) for local checks.

## License

Aeolus is licensed under the [GNU Affero General Public License v3.0 only](LICENSE).
The Markdown renderer retains its [MIT license](tui/src/markdown/LICENSE).
