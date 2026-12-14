import type { Subject, Store } from "../../core/db.ts";
import { id } from "../../core/config.ts";
import type {
  Candidate,
  Target,
  Change,
  Management,
} from "../../contracts/session.ts";
import type { Notice } from "../../core/inbox.ts";
import type { Plan } from "./router.ts";
import { answerText } from "../../contracts/question.ts";

function updated(c: Candidate) {
  return new Date(c.updatedAt).toISOString().slice(0, 16) + "Z";
}
function activity(c: Candidate) {
  return c.activity && (c.activity.status === "busy" ? "Busy" : "Open");
}
function describe(c: Candidate) {
  const label = [
    c.adapter,
    activity(c),
    c.activity?.terminal,
    updated(c),
    c.title,
  ]
    .filter(Boolean)
    .join(" · ");
  // Keep the whole ID even when two long display labels coincide.
  return label.slice(0, 120) + " · " + c.id;
}
export function confirmSession(c: Candidate, refreshed = false): Plan {
  return {
    kind: "confirm",
    action: { type: "adopt", candidate: c },
    answer: [
      refreshed
        ? "Session changed. Review the updated session before adopting it."
        : "Adopt this session?",
      [c.adapter, c.title].filter(Boolean).join(" · "),
      "Project   " + c.cwd,
      "Session   " + c.id,
      ...(c.activity ? ["Status    " + activity(c)] : []),
      ...(c.activity?.terminal ? ["Terminal  " + c.activity.terminal] : []),
      "Updated   " + updated(c),
      "",
      c.activity
        ? "Close the other client before confirming. Aeolus will check again."
        : "Close any other client using this session first.",
      "Aeolus will resume this session on your next message. No work starts now.",
      "The fast model will receive a short excerpt to suggest a title.",
    ].join("\n"),
  };
}
export function discovered(options: Candidate[], unavailable: string[]): Plan {
  const warning = unavailable.length
    ? "Unavailable: " + unavailable.join(", ") + ".\n"
    : "";
  if (!options.length)
    return {
      kind: "direct",
      answer: warning + "No eligible external sessions found.",
    };
  if (options.length === 1) {
    const plan = confirmSession(options[0]);
    plan.answer = warning + plan.answer;
    return plan;
  }
  return {
    kind: "choose",
    answer:
      warning +
      "Select one external session in " +
      options[0].cwd +
      ". Review the selection before confirming.",
    form: { choices: options.map(describe) },
    action: { type: "selectSession", options },
  };
}
export function selectSession(
  item: Notice,
  body: Record<string, unknown>,
): Plan {
  if (item.action?.type !== "selectSession" || body.decision !== undefined)
    throw Error("Select a session first");
  const selection = answerText(item.form, body);
  return confirmSession(
    item.action.options[item.form!.choices.indexOf(selection)],
  );
}

function target(s: Subject): Target {
  return { id: s.id, revision: s.titleRevision ?? "" };
}
export function chooseSubject(options: Subject[], change: Change): Plan {
  if (!options.length)
    return { kind: "status", answer: "No matching subjects" };
  if (options.length > 12)
    throw Error("Narrow the selection with a title, directory or subject ID.");
  if (options.length === 1)
    return {
      management: { type: "manage", target: target(options[0]), change },
    };
  return {
    kind: "choose",
    answer:
      "Select a conversation to " +
      change.operation +
      (change.operation === "rename" ? " to " + change.title : "") +
      ".",
    form: {
      choices: options.map((s) =>
        [s.title, s.adapter, s.cwd, s.id].join(" · "),
      ),
    },
    action: { type: "selectSubject", options: options.map(target), change },
  };
}

export function selectSubject(
  item: Notice,
  body: Record<string, unknown>,
): Management {
  if (item.action?.type !== "selectSubject" || body.decision !== undefined)
    throw Error("Select a subject first");
  const index = item.form!.choices.indexOf(answerText(item.form, body));
  return {
    type: "manage",
    target: item.action.options[index],
    change: item.action.change,
  };
}

export function currentTarget(db: Store, t: Target) {
  const s = db.subject(t.id);
  if (target(s).revision !== t.revision)
    throw Error("Conversation changed. Request the change again.");
  return s;
}

export function rename(db: Store, job: Management, suggestion?: string) {
  const s = currentTarget(db, job.target);
  const change = job.change;
  s.title = change.operation === "rename" ? change.title : suggestion!;
  s.naming = change.operation === "rename" ? "manual" : "generated";
  s.titleRevision = id();
  db.put("subjects", s);
  db.event("subject.renamed", s.id);
  return s;
}
