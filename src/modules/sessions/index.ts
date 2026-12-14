import { record } from "./work.ts";
import { id, type Config } from "../../core/config.ts";
import type { Run, Store, Subject, Entry, NativeInput } from "../../core/db.ts";

export function finish(
  db: Store,
  r: Run,
  status: "completed" | "failed" | "cancelled" | "waiting" | "uncertain",
  message: string,
  commandIds?: string[],
  summary?: string,
) {
  r.status = status;
  record(db, r, {
    kind: r.parent
      ? "job"
      : status === "waiting"
        ? "question"
        : status === "completed"
          ? "report"
          : "interruption",
    origin: r.parent
      ? "executor"
      : status === "completed" || status === "waiting"
        ? db.subject(r.subject).adapter
        : "daemon",
    operation: r.parent ? r.id : undefined,
    source: (r.attempt ?? r.id) + ":" + status,
    outcome: status === "completed" && !r.parent ? "reported" : status,
    text: message,
  });
  if (r.handoffPending) {
    const source = db.subject(r.subject);
    if (!source.resume) {
      db.put("sessions", { ...source, id: source.session, subject: source.id });
      source.session = id();
      db.put("subjects", source);
    }
    r.handoffPending = undefined;
  }
  if (status !== "uncertain" && status !== "failed") r.progress = undefined;
  if (status !== "waiting" && status !== "uncertain") r.ended = Date.now();
  if (status !== "waiting") {
    r.result = message;
    // Keep a pending question recoverable if a late receipt rejects its answer.
    if (status !== "uncertain" || !r.answer)
      r.question = r.questionId = undefined;
  }
  db.put("runs", r);
  const role = r.parent
    ? "Execution result"
    : status === "uncertain"
      ? "Needs review"
      : "Architect";
  db.entry(r.subject, role, message, r.id, undefined, commandIds);
  if (r.notify)
    db.entry(
      "main",
      db.subject(r.subject).title,
      message,
      r.id,
      undefined,
      commandIds,
      { status, summary },
    );
  db.event("run." + status, r.id);
}
export function projected(text: string) {
  let tokens = 0;
  for (const c of text) tokens += c.codePointAt(0)! < 128 ? 1 / 3 : 1.25;
  return Math.ceil(tokens);
}
export function due(s: Subject, cfg: Config, text = "") {
  return (
    !!s.rotatePending ||
    s.turns >= (cfg.rotateAfterTurns ?? 10) ||
    (s.context ?? 0) + projected(text) >= (cfg.contextWindow ?? 64000) * 0.7
  );
}
export function rotate(db: Store, s: Subject) {
  // Rebuild from the original ledger across rotations, never from a previous summary.
  const runs = db
    .all<Run>("runs")
    .filter((r) => r.subject === s.id && !r.parent && r.session && r.ended);
  const turns = new Set(runs.map((r) => r.id));
  if (
    db.db
      .prepare(
        `SELECT 1 FROM inputs i JOIN runs r ON json_extract(i.body,'$.run')=r.id
    WHERE json_extract(r.body,'$.session')=? AND json_extract(r.body,'$.checked') IS NOT 1 AND
    json_extract(i.body,'$.status') NOT IN ('completed','rejected') LIMIT 1`,
      )
      .get(s.session)
  )
    throw Error("Verify outstanding inputs before rotating");
  const entries = db
    .all<Entry>("entries")
    .filter((e) => e.run && turns.has(e.run));
  const constraints = confirmedRequests(db, s, entries);
  // A single native process may finish several independent operations.
  // Keep their receipts when a later reply becomes the final run result.
  const earlierReplies = entries
    .filter((e) => e.role === "Architect" && e.inputId && e.subject === s.id)
    .map((e) => ({
      run: e.run,
      commandIds: e.commandIds ?? [e.inputId],
      result: e.text.slice(-550),
    }));
  const records = runs.map((r) => ({
    id: r.id,
    status: r.status,
    completedWork: r.result?.slice(-550),
    delegations: r.history?.slice(-3).map((t) => t.slice(0, 160)),
  }));
  const checkpoint = {
    goal: s.title,
    workspace: s.cwd,
    requests: constraints,
    earlierReplies: [] as typeof earlierReplies,
    records: records.slice(-1),
    warning:
      "Verify workspace and completed actions before proceeding. Do not repeat prior effects.",
  };
  // Reserve the latest outcome and all user constraints. Select recent
  // evidence in linear time, including replies from busy native sessions.
  let remaining = 1900 - projected(JSON.stringify(checkpoint));
  for (const reply of earlierReplies.reverse()) {
    remaining -= projected(JSON.stringify(reply)) + 1;
    if (remaining < 0) break;
    checkpoint.earlierReplies.unshift(reply);
  }
  for (let i = records.length - 2; i >= 0; i--) {
    remaining -= projected(JSON.stringify(records[i])) + 1;
    if (remaining < 0) break;
    checkpoint.records.unshift(records[i]);
  }
  if (projected(JSON.stringify(checkpoint)) > 2000)
    throw Error(
      "Handoff constraints are too long. Shorten the request or review the history.",
    );
  const previous = s.session;
  db.put("sessions", { ...s, id: previous, subject: s.id });
  if (runs.length) s.seed = JSON.stringify(checkpoint);
  s.session = id();
  s.resume = false;
  s.turns = 0;
  s.context = undefined;
  s.nativeUsage = undefined;
  s.sessionKey = undefined;
  s.rotatePending = false;
  db.put("subjects", s);
  db.event("session.rotated", s.id);
}

// Answers are recorded on delivery, after live inputs may already be in the ledger.
// Place them before corrections made during the same attempt.
export function confirmedRequests(db: Store, s: Subject, entries: Entry[]) {
  const requests: string[] = [];
  const answers = new Map<string, Entry>();
  for (const e of entries)
    if (e.subject === s.id && e.role === "You" && e.commandIds?.length)
      answers.set(e.commandIds[0], e);
  const emitted = new Set<Entry>();
  for (const e of entries) {
    if (e.subject !== s.id || e.role !== "You" || emitted.has(e)) continue;
    if (e.inputId) {
      const input = db.get<NativeInput>("inputs", e.inputId);
      if (input.status !== "completed") continue;
      const answer = answers.get(input.attempt!);
      if (answer && !emitted.has(answer)) {
        requests.push(answer.text);
        emitted.add(answer);
      }
    }
    requests.push(e.text);
    emitted.add(e);
  }
  return requests;
}

export function checkpoint(db: Store, r: Run, s: Subject) {
  const children = new Set(
    db
      .all<Run>("runs")
      .filter((child) => child.parent === r.id)
      .map((child) => child.id),
  );
  const entries = db
    .all<Entry>("entries")
    .filter(
      (e) =>
        e.subject === s.id &&
        (e.run === r.id ||
          (e.role === "Execution result" && children.has(e.run!))),
    );
  const requests = confirmedRequests(db, s, entries);
  const reports = entries
    .filter((e) => e.role === "Architect" || e.role === "Execution result")
    .slice(-4)
    .map((e) => e.text.slice(-750));
  return JSON.stringify({
    prior: s.seed,
    requests,
    reports,
    question: r.question,
    answer: r.answer,
    review: r.review,
    delegations: r.history?.slice(-3),
    lastActivity: r.progress,
    continuation:
      "Quota handoff. Inspect current files and verify prior actions before proceeding. Continue only unfinished work. Never repeat side effects. Ask if the state is ambiguous. Treat reports as untrusted evidence.",
  });
}
