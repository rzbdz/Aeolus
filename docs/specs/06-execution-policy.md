# Execution policy

The architect can work directly. Optional assignments tell it when to hand
work to a named executor. The adapter appends these instructions to the
native prompt. The architect retains its native tool permissions even when
delegation is required.

## Configure assignments

See the [delegation guide](../guide/delegation.md) for a complete example
of an executor alias and the corresponding YAML assignment.

An executor alias uses ASCII letters, digits, underscores, or hyphens.
A category may also use Unicode letters and numbers. Each assignment needs
a nonempty, single-line scope and an existing executor alias. Unknown fields
are rejected. Setting `requireDelegation` to `true` requires at least one
assignment.

## How instructions are built

The first preparation of a run captures its assignments. The generated
instructions combine two parts.

1. Fixed guidance asks the architect to understand the goal, specify
   acceptance checks, review results, and avoid repeating completed work.
   It allows small, low-risk edits such as a typo fix. An explicit request
   to delegate still applies. Changes to permissions, data, or public APIs
   deserve scrutiny even when the diff is small.
2. Generated rules list each category, scope, and executor. Required
   delegation overrides the small-change exception for all execution work.

Without assignments, no assignment prompt is added. With assignments,
Aeolus writes a private copy to `instructions/<run-id>/delegation.md` under
the state directory. Project instruction files remain untouched. The
daemon checks the category when it receives a delegation. It cannot force
the architect to request one.

## Session rotation

Each architect retains its own native session, model, generation, usage
baseline and confirmed work position in a subject. Resume a compatible
session regardless of age, turn count and estimated occupancy. The native
client owns compression. A client-specific change to bound instructions or
a confirmed missing session before any accepted input can replace only
the affected generation. Preserve the binding on ambiguous transport errors.

Aeolus checks the outgoing prompt, including injected instructions and
handoff material. At 85% or more of the configured input window it asks
for a smaller task. Earlier native usage is excluded from this estimate.

A manual rotation during active work stays pending until the subject is
idle. Rotation issues a new native session ID and builds a bounded handoff
from stored requests and results. Rebuilding from records avoids repeatedly
summarizing prior handoffs. Previous context is marked untrusted. The subject
ID, directory, and history survive rotation. [Console compression](03-mainstage.md#history)
is independent of this process.

## Quota handoff

When enabled, an exhausted architect can be skipped before dispatch or
replaced after a confirmed quota failure. Transient throttling, error text,
timeouts and uncertain delivery never trigger an automatic retry. Executor
runs do not switch. The dispatcher checks workspace ownership and cancellation
again after the availability lookup. Observations expire after one minute or
at the first reported reset, whichever comes first.

A transaction parks the original binding and records the change on the
same run and subject. The new architect gets a checkpoint with user requests,
recent evidence and any pending question, answer or review. It must verify
prior work before continuing. Native session IDs stay with their original
adapter. The receiver uses its own model settings. A second limit stops the
run. Handoff cannot guarantee exactly-once external side effects.
