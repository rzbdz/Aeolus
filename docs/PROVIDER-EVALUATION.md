# Native console provider evaluation

**Decision: keep both native console providers disabled.** The
[release criteria](specs/10-model-providers.md#release-decision) require
isolated inference and a supported billing path. Native project architects
have a different permission boundary and remain available.

## Reproduce the transport checks

Run `node probes/console-providers.ts` with both CLIs installed. The probe
sets temporary homes, a separate working directory, synthetic instruction
markers, a harmless MCP process that writes a marker and loopback endpoints.
It inspects outgoing requests, including incremental tool declarations.
It prints observed capabilities. A successful probe run means the
measurement completed, not approval to ship a provider. No live option
is provided. The probe sends a synthetic success to Codex and a deliberate
HTTP error to stop Claude Code after observing its request.

| Observation | Codex CLI 0.177.3 | Claude Code 2.1.310 |
| --- | --- | --- |
| Requested ID in loopback payload | `gpt-6-luna` | `claude-haiku-5-5` |
| Model-visible tools | `exec`, `wait`, `request_user_input_async` | `StructuredOutput` |
| Instruction marker visible | Yes | No |
| Test MCP process started | Yes | No |
| Time to first outbound request in one local run | 925 ms cold, 703 ms on a second temporary thread | 782 ms cold |
| Subscription decision | Blocked by ambient capabilities | Blocked by authentication and permitted use |

The MCP fixture intentionally exits without a handshake. Timings include
startup and fixture overhead. Claude Code sent two requests after the
error in that run. Neither transport reached live evaluation. Routing
accuracy, end-to-end median and p95, billed tokens and quota deltas remain
unmeasured. Fixture token counts are synthetic. The endpoint regression
suite provides a functional baseline only.

## Decision record

1. The [Codex client integration](https://developers.openai.com/codex/app-server/)
   supports native login and model discovery. On the evaluation machine
   `account/read` identified ChatGPT and `model/list` included the requested
   ID. Two read-only ephemeral threads with empty environments still
   inherited instructions and MCP startup. Removing the ambient fixture
   left tool declarations in the request. A separate loopback check with
   `codex exec --ignore-user-config --ignore-rules --ephemeral` avoided the
   MCP marker but still sent the global instruction marker and tool
   definitions. The installed server rejected
   `thread/sample` on an ephemeral root. Account discovery alone cannot
   authorize production routing.
2. The installed Claude Code CLI describes `--bare` as bypassing OAuth and
   keychain reads. Its isolated API fixture cannot establish subscription
   support. The [credential rules](https://code.claude.com/docs/en/legal-and-compliance)
   distinguish user login to the original CLI from third-party subscription
   routing. Verify permission for this use and an isolated login path before
   any subscription test.

Re-evaluate each candidate separately when these conditions change. Repeat
the marker checks first, then run the [approved synthetic cases](PROBES.md#console-provider-evaluation)
against the exact model ID with fresh permission. Do not work around these
limits by reading vendor credential files or switching to paid API keys.
