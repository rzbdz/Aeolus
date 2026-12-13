# Console model providers

**Development status.** The model service and Pi endpoint provider are
implemented. The native configurations below are design examples only.
Both native providers are disabled following the [transport evaluation](../PROVIDER-EVALUATION.md).
Use the [configuration guide](../guide/configuration.md#configure-the-main-console)
for supported settings. Signing in to an architect CLI does not enable
subscription routing.

## User goal

A user with one supported subscription should be able to sign in through
the vendor's CLI, choose a fast model and route work without configuring
an API endpoint, API key, reasoning model or executor. The same CLI may
handle project work with a different model. A shared login can draw on
the same allowance for both jobs.

## Configuration contract

A role names the purpose of a call. Its provider selects the transport
and its model identifies the exact requested model. The console uses
`fast` for direct answers, routing and compaction. `reasoning` remains
optional and unused. Omitting it must never trigger a lookup or login.

### Codex candidate

```json
{
  "models": {
    "fast": { "provider": "codex", "model": "gpt-6-luna" }
  },
  "architect": { "adapter": "codex", "enabled": ["codex"] }
}
```

### Claude Code candidate

```json
{
  "models": {
    "fast": { "provider": "claude", "model": "claude-haiku-5-5" }
  },
  "architect": { "adapter": "claude", "enabled": ["claude"] }
}
```

These examples use the full IDs from the [Codex model catalog](https://developers.openai.com/codex/models/)
and [Claude Code model reference](https://code.claude.com/docs/en/model-config).
Availability depends on account, workspace and CLI version. The matching
architect in each example is a user choice. Changing the architect or
handing off a subject must leave the console provider unchanged.

### Validation and compatibility

| Input | Required behavior |
| --- | --- |
| Existing endpoint with no `provider` | Keep the v0.1.1 Pi path and existing model ID, credential lookup and compression settings. |
| `provider: openai-compatible` | Apply the [existing endpoint rules](02-capability-hub.md#model-roles). The endpoint owns its model namespace. |
| Native provider | Require an explicit full model ID. Reject shorthand such as `haiku`, `luna`, `default` and rolling selectors. Reject `baseUrl`, `api` and `apiKeyEnv`. |
| Unknown provider or unsupported model | Identify the field and suggest checking the native model list. Never silently change provider, model or billing method. |
| No fast role | Keep direct replies to existing subjects available. Explain the missing configuration when new work needs routing. |

Use provider-specific ID validation and the account's model list where
available. Do not hard-code the two examples as an allowlist. Pass the
requested ID unchanged and reject a conflicting resolved ID. A missing
local CLI or expired login is a runtime availability error. A disabled
console starts no model processes.

Keep the existing local context and output limits as conservative defaults.
Include provider framing and response schemas in input estimates. A provider
with a smaller verified window must use the smaller limit. Keep the
architect's context window and the Pi executor's private settings independent.

## Request and ownership boundaries

```text
Console exchange or history compaction
  -> mainstage builds a bounded snapshot and an output contract
  -> model service resolves the fast role
      -> Pi Agent Core / Chat Completions
      -> native Codex inference
      -> native Claude Code inference
  -> mainstage validates the answer, proposal or summary
  -> daemon commits the exchange or advances the summary cursor
```

| Owner | Responsibilities |
| --- | --- |
| Bootstrap | Register the model service through Cordis before the console and dispose it after the console stops. |
| Model service | Resolve a role, load a registered provider on demand, enforce deadlines and deliver cancellation. |
| Provider | Translate one request into a native call and return its result, resolved model and usage when available. |
| Mainstage | Own prompts, action schemas, history filtering, concurrent exchanges, compaction and validation. |
| Dispatcher | Start project work only after the daemon commits a validated action. |

Keep the provider interface in `src/contracts/` and built-ins under
`src/modules/models/`. Only bootstrap imports Cordis. Providers receive
their own settings and a request, with no database, project directory,
architect session ID, executor configuration or dispatch capability.

A request carries a unique ID, system instructions, bounded input, output
contract, limits, deadline and cancellation signal. Each call yields one
result or one error. The two output contracts are:

- **Console turn.** Return a nonempty direct answer or exactly one proposal
  from the [routing rules](03-mainstage.md#routing-rules). Pi may encode
  proposals as tool calls. Native providers use structured output. Both
  must pass the same schema and exchange checks before any action.
- **Compaction.** Return only summary text for the settled prefix. Reject
  proposals, empty results and truncated output. Keep the previous summary
  and cursor on failure.

Retain the 60-second inference deadline including cold startup. Never
retry an ambiguous call automatically. A timeout, cancellation, process
exit or invalid response has no dispatch effect. Discard late responses.
On shutdown cancel active calls and reap owned children. A process failure
must settle every affected request exactly once.

## Native provider requirements

A routing call has no project context. Use a neutral private process
directory, disable project discovery and exclude ambient instructions,
plugins, hooks, MCP servers and file, command or network tools. Only the
provider's own inference and authentication traffic is needed. A read-only
filesystem alone still allows reading files. Reject any provider setup
that cannot enforce this boundary before inference.

Keep one logical console history in Aeolus. Each concurrent request gets
an independent ephemeral context. A shared transport may remain warm only
if calls can run concurrently, responses correlate by request ID and
cancelling one turn leaves the others intact. Never resume an architect
thread or persist a routing conversation in the native session picker.

- **Codex.** Evaluate a daemon-owned [App Server](https://developers.openai.com/codex/app-server/)
  with account model discovery, temporary threads and structured turn
  output. Compare cold and warm calls. Verify isolation independently of
  the full-access architect adapter.
- **Claude Code.** Evaluate the unmodified [CLI](https://code.claude.com/docs/en/cli-reference)
  with an explicit model, no tools, structured output and disabled session
  persistence. Measure startup separately from inference. Do not assume
  that CLI login alone permits third-party subscription routing.

The user signs in through the vendor's own client. Aeolus must never
extract, copy, proxy or store subscription tokens. Confirm the intended
authentication and billing mode before sending user input. Do not inherit
an API key as a fallback for a requested subscription. If entitlement,
billing mode or permitted use cannot be established, leave that integration
unavailable. Review the [Claude Code credential rules](https://code.claude.com/docs/en/legal-and-compliance)
and [Codex authentication guide](https://developers.openai.com/codex/auth/)
before a live trial. A provider may ship independently of the other.

An exhausted account produces a visible routing error. Architect handoff
only applies to project runs. Consume existing usage observations when
the account matches, avoid per-message quota probes and avoid counting
the same observation twice. Record timings and usage when reported.
Keep prompts, credentials and transcripts out of diagnostic logs.

## Release decision

Run the [provider evaluation](../PROBES.md#console-provider-evaluation)
before building production adapters. Record a separate decision for each
candidate. A provider with unresolved permissions, model substitution,
tool access, persistent routing history or cross-turn leakage cannot ship.
The existing endpoint path must remain usable independently. Automatic
model selection, provider failover, new TUI selectors and reasoning-based
routing are outside this release.
