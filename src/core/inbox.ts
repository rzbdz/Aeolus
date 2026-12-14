import type { Form } from "../contracts/question.ts";
import type { Run, Store } from "./db.ts";
import { id } from "./config.ts";

export type Notice = {
  id: string;
  source: string;
  subject: string;
  kind: "unread" | "question" | "confirmation" | "review";
  at: number;
  text: string;
  questionId?: string;
  form?: Form;
  requiresResolution?: boolean;
};

// The item ID identifies a specific transcript entry. A later question on
// the same run replaces its predecessor without reusing its reply address.
export function publish(db: Store, item: Omit<Notice, "at">) {
  db.db.prepare("INSERT OR REPLACE INTO inbox VALUES(?,?,?)").run(
    item.id,
    item.source,
    JSON.stringify({
      ...item,
      at: Date.now(),
      text: item.text.slice(0, 320),
    }),
  );
  db.event("inbox.added", item.id);
}

export function withdraw(db: Store, source: string) {
  const row = db.db
    .prepare("DELETE FROM inbox WHERE source=? RETURNING id")
    .get(source);
  if (row) db.event("inbox.removed", String(row.id));
}

export function markRead(db: Store, key: string) {
  const item = db.get<Notice>("inbox", key);
  if (
    item.kind !== "unread" &&
    (item.kind !== "review" || item.requiresResolution)
  )
    throw Error("This item requires a response or resolution");
  withdraw(db, item.source);
  return { itemId: key };
}

export function notifyRun(db: Store, r: Run, key: string, text: string) {
  if (r.status === "cancelled" || (r.parent && r.status !== "uncertain")) {
    withdraw(db, r.id);
    return;
  }
  publish(db, {
    id: key,
    source: r.id,
    subject: r.subject,
    text,
    kind:
      r.status === "completed"
        ? "unread"
        : r.status === "waiting"
          ? "question"
          : "review",
    form: r.status === "waiting" ? r.form : undefined,
    questionId: r.status === "waiting" ? r.questionId : undefined,
    requiresResolution: r.status === "uncertain" || undefined,
  });
}

export function migrateInbox(db: Store) {
  db.db
    .exec(`CREATE TABLE inbox (id TEXT PRIMARY KEY, source TEXT NOT NULL UNIQUE, body TEXT NOT NULL);
    PRAGMA user_version=5;`);
  // Keep existing decisions and the latest failure, never replay past successes.
  const latest = new Set<string>();
  for (const r of db.all<Run>("runs").reverse()) {
    if (!r.subject) continue;
    const failure =
      !r.parent && r.status === "failed" && !latest.has(r.subject);
    if (!r.parent) latest.add(r.subject);
    if (!failure && r.status !== "waiting" && r.status !== "uncertain")
      continue;
    const key = id();
    db.db
      .prepare(
        `UPDATE entries SET body=json_set(body,'$.id',?)
      WHERE rowid=(SELECT max(rowid) FROM entries WHERE json_extract(body,'$.run')=?
        AND json_extract(body,'$.subject')=? AND json_extract(body,'$.role')<>'You')`,
      )
      .run(key, r.id, r.subject);
    notifyRun(db, r, key, r.question ?? r.result ?? r.status);
  }
}
