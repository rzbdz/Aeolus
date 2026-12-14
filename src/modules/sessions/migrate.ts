import type { Entry, NativeInput, Run, Store, Subject } from "../../core/db.ts";
import { id } from "../../core/config.ts";
import { record } from "./work.ts";

// Legacy transcripts contain no proof of what a particular native session saw.
// Import visible subject entries once, retaining the active native identity.
export function adopt(db: Store, s: Subject) {
  if (s.generation) return;
  s.generation = id();
  s.through = 0;
  delete s.seed;
  db.put("subjects", s);
  const runs = db.db
    .prepare(
      "SELECT body FROM runs WHERE json_extract(body,'$.subject')=? ORDER BY rowid",
    )
    .all(s.id)
    .map((row) => JSON.parse(String(row.body)) as Run);
  if (!s.resume && !runs.some((r) => r.session)) return;
  const byId = new Map(runs.map((r) => [r.id, r]));
  const entries = db
    .all<Entry>("entries")
    .filter((e) => e.subject === s.id && e.run);
  const answers = new Map<string, Entry>();
  for (const e of entries)
    if (e.role === "You" && e.commandIds?.length)
      answers.set(e.commandIds[0], e);
  const seen = new Set<Entry>();
  let count = 0;
  function importEntry(e: Entry) {
    if (seen.has(e)) return;
    const r = byId.get(e.run!);
    if (!r || (!r.session && !r.parent && !r.ended)) return;
    seen.add(e);
    if (e.role === "You") {
      const input = e.inputId
        ? db.get<NativeInput>("inputs", e.inputId)
        : undefined;
      const answer = input?.attempt && answers.get(input.attempt);
      if (answer) importEntry(answer);
      record(db, r, {
        kind: input ? "correction" : e.commandIds ? "answer" : "request",
        source: "legacy:" + count++,
        origin: "user",
        outcome: input?.status ?? "historical",
        text: e.text,
      });
    } else if (
      [
        "Architect",
        "Execution result",
        "Delegated task",
        "Needs review",
      ].includes(e.role)
    ) {
      record(db, r, {
        kind: r.parent ? "job" : e.role === "Needs review" ? "gap" : "report",
        origin: "history",
        source: "legacy:" + count++,
        operation: r.parent ? r.id : e.inputId,
        outcome: "reported",
        text: e.text,
      });
    }
  }
  for (const e of entries) importEntry(e);
  for (const run of runs) {
    if (run.parent || !run.session) continue;
    for (const [index, task] of (run.history?.slice(-3) ?? []).entries())
      record(db, run, {
        source: "legacy:job:" + run.id + ":" + index,
        kind: "job",
        origin: "history",
        outcome: "historical",
        text: task,
      });
    if (
      run.result &&
      !entries.some((e) => e.run === run.id && e.text === run.result)
    )
      record(db, run, {
        source: "legacy:report:" + run.id,
        kind: "report",
        origin: "history",
        outcome: run.status,
        text: run.result,
      });
  }
  record(
    db,
    { id: "migration", subject: s.id, status: "completed", text: "" },
    {
      kind: "gap",
      source: "migration",
      origin: "daemon",
      text: "Earlier native delivery and effects are unverified. Check before repeating any work.",
    },
  );
}
