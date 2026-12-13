# Configuration and capabilities

The daemon reads configuration at startup. Starting new work requires
`models.fast` as shown in the [configuration guide](../guide/configuration.md).
Existing subjects accept direct replies even when routing is unavailable.

## Files

| Location | Purpose |
| --- | --- |
| `~/.config/aeolus/config.json` | Models, architect, executor aliases, and lifecycle settings |
| `credentials.env` beside the JSON file | Optional local credential values |
| `delegation.yaml` beside the JSON file | Optional task categories and assignments |
| `~/.local/state/aeolus/` | Private database, socket, worker files, and generated instructions |

Set `AEOLUS_CONFIG` to the JSON file path and `AEOLUS_HOME` to the state
directory. Keep the configuration in a dedicated directory outside your
projects. Clients and the daemon must agree on the state directory.

## Top-level JSON fields

| Field | Default | Meaning |
| --- | --- | --- |
| `architect.adapter` | `claude` | Registered adapter for a new subject |
| `architect.enabled` | All registered adapters | Ordered IDs for usage checks and eligible architects, including the default |
| `architect.autoHandoff` | `false` | Allow one [quota handoff](06-execution-policy.md#quota-handoff) per run |
| `architect.model` | Omitted | Optional model argument passed to the native CLI |
| `modules.mainstage.enabled` | `true` | Start the Pi console service |
| `modules.quota.enabled` | `true` | Collect usage and permit quota checks |
| `modules.delegation.enabled` | `true` | Generate assignment rules and start delegated work |
| `models` | Omitted | Main console model settings |
| `executors` | `{}` | Map of aliases to [executor settings](../guide/delegation.md) |
| `timeoutMs` | 900000 | Worker attempt timeout in milliseconds |
| `rotateAfterTurns` | 10 | Architect turn threshold for rotation |
| `contextWindow` | 64000 | Estimated architect context capacity in tokens |

Use positive integers for the three lifecycle settings. Unknown top-level
fields are rejected. The architect context window and the console model
window are independent.

## Model roles

The optional `provider` field defaults to `openai-compatible`. This is
the only accepted provider. The daemon rejects other provider names
before resolving an endpoint or fetching credentials. The
[native designs](10-model-providers.md#configuration-contract) remain
unavailable.

Each configured role takes a `model` identifier and `baseUrl`. The supported
API is `openai-completions`. Use an endpoint compatible with Chat Completions
and the `max_tokens` field. URLs cannot contain credentials, a query, or a
fragment. HTTP is accepted only for loopback hosts.

| Model field | Default | Meaning |
| --- | --- | --- |
| `apiKeyEnv` | Omitted | Name of a variable containing the key |
| `contextWindow` | 16384 | Model context capacity |
| `maxTokens` | 2048 | Maximum generated tokens |
| `compression.headroomTokens` | One eighth of the window, rounded down | Space reserved for framing and growth |
| `compression.thresholdRatio` | 0.8 | Fraction of the window at which to compact history |
| `compression.retainRatio` | 0.16 | Fraction of the input space reserved for recent history |

The compression threshold is the smaller of the configured window fraction
and the space remaining after output and headroom. The retention target uses
the window minus output capacity. Aeolus rounds both down. Ratios must be
greater than zero and at most one. Retention must be positive, and the
threshold must exceed retention by more than 512 tokens.

The console uses `fast` exclusively. Configuring `reasoning` does not enable
fallback. The daemon resolves a named key from its environment first, then
from a private regular file named `credentials.env`. A configured but missing
key causes inference to fail. The dispatcher removes configured model key
variables from the worker environment. Pi executors use their private agent
directories for provider settings and authentication. Other environment
variables and readable files may still be accessible to a worker.

## Capability boundaries

The console receives a fixed set of proposal tools. Project tools come from
the selected architect CLI. The executor registry resolves configured aliases.
Configuration does not install plugins or grant isolation. See the
[adapter contract](04-module-system.md) for how each boundary is enforced.
