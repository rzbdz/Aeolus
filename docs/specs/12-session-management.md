# Managed conversations and the inbox

A **subject** is a project conversation managed by Aeolus. Its title is
editable. Its identity survives a rename, native rotation and architect
handoff. A **native session** belongs to one client. Several sessions in the
same directory can have completely different histories. A **tab** is a
view owned by one terminal. Closing a tab changes no durable state.

## Attention and activity

Use one durable inbox, shared by all clients. The event stream tells a
client to reload. Advancing that stream cannot acknowledge an item.
Commit an item with its source, carry a stable message reference and
expose only pending items in the snapshot.

| Item | Producer | Leaves the inbox when |
| --- | --- | --- |
| Unread | A final console answer or top-level architect result | The user opens the linked reply |
| Question | The console or architect needs a response | The intended recipient accepts the answer or the request ends |
| Confirmation | A proposed change needs permission | The user accepts, declines or the proposal becomes stale |
| Review | A failure, interruption or ambiguous outcome | A failure is read or uncertain delivery is reconciled |

Keep one item per reply even when it appears in two transcripts. Preserve
multiple replies in one subject, including a reply followed by a new run.
Progress, tool events, dispatch receipts and delegated child reports belong
in activity. On upgrade preserve outstanding decisions without flooding the
inbox with old successes.

- `Space e` groups managed conversations and shows attention counts.
- `Space n` lists individual items, including console items. Opening the
  list leaves them pending. Open a result at its source or respond to the
  selected question. Reading a question cannot answer it.
- `Space f` shows activity. `Space b d` only unpins a tab.
- A console inbox query reads the same pending set and cannot clear it.

## Questions and confirmations

A question has a stable identity, issuer, prompt and reply address. A
response carries the question identity. Support text, one choice, several
choices and optional custom text. Keep older plain architect questions
valid. Bound prompts and options. Validate selections against the stored
question. Show the full prompt before accepting a decision.

Bind console clarifications to their source exchange. Preserve the
[standalone directory rule](03-mainstage.md#routing-rules). An architect
answer belongs to the waiting run. Keep existing explicit commands and
restore the same question on rejected delivery. Do not hold a worker,
workspace or model request open while awaiting input. Other subjects and
independent console exchanges can continue.

The fast model can **propose** a target for natural language. Never let
model text supply approval, change the response or fabricate a target.
Use an explicit, addressed user decision for sensitive actions. Recheck the
target, available choices and current state inside the commit. Duplicate
submission, stale prompts, restart and two competing clients must have at
most one effect. Dismissing a view leaves the decision pending.

## Discover and adopt

Discovery begins only with a console request for an external conversation
in an explicitly named project. Check the literal directory against the
request, canonicalize it, then ask the enabled adapter for a bounded list.
Never enumerate native histories at startup, on a timer, while routing
ordinary work or on opening a panel. Exclude child, archived and
already bound sessions. Keep candidates outside the subject catalog.

Show the directory, architect and distinguishing information. Include
open sessions and mark a busy client separately from an idle one. Show
the terminal or tmux pane when it can be identified. Recheck its location
if the client is still open. Keep these details local to the search.
A user can review an open session and close the other client before
confirming. Aeolus never closes it for them.

Even a single candidate requires consent. On confirmation, check client
activity again along with native identity, profile, revision, workspace
and ownership. Refuse an open session, a changed record or a competing
claim. A client may append records on exit. If a previously open session
closed with a new revision, offer that same ID for fresh confirmation.
Discard the stale approval and the returned messages. Do not repeat the
model request or broaden the search. Local client metadata cannot prove
the absence of an external writer on another host.

Confirmation creates one subject bound to the original native ID. It
starts no project work. Retain only bounded visible conversation evidence,
excluding private reasoning, tool data and internal prompts. Keep it out of
the global routing history. Resume that identity on the first request.
Surface a failed first resume without silently substituting a fresh
conversation. Subsequent work follows [task continuity](11-task-continuity.md).

## Naming

Use a provisional label immediately. Request a short title from the fast
role once there is useful content, using a bounded sample of the goal and
result. Keep title inference independent of routing and dispatch. Exclude
tool traces, private reasoning and unselected candidates. Do not backfill
every historical subject on upgrade. Keep the existing title on failure.

Handle explicit rename and regeneration requests through the console.
A manual name wins over a late automatic result. A rename changes the
Aeolus display label only. Keep native IDs, history and draft addresses.

## Detach and delete

Initiate both operations in console language. Ask for a target when several
subjects match. Show the target, project and exact consequences before
confirmation. Refuse mutations of active or uncertain work, recheck the
identity on commit and invalidate stale proposals.

- **Detach** hides a subject from management. Retain local history,
  bindings and drafts so the user can explicitly restore it.
- **Delete** removes the subject's local records, links and drafts. Keep
  the original native session by default. A separate, explicit native
  scope must name the affected session and require confirmation. Fail
  closed for unsupported targets or ambiguous effects. Never delete a
  checkout, worktree or client profile. Never replay a native delete on
  recovery.

Shared console messages and existing backups have independent lifetimes.
Removing a subject cannot recall information already sent to a model.

## Verification

Exercise each boundary with isolated state and synthetic records. Include
clients opening or closing between discovery and confirmation, missing
terminal metadata, restart, stale selection, duplicate delivery, disabled
adapters, conflicting directories and lookalike titles. Verify actual
terminal keys and native resume against a loopback server. Keep paid model
tests [separate](../PROBES.md#live-fast-model-routing).
