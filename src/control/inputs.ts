import { correction } from "../modules/sessions/work.ts";
import { Architects } from "../modules/architects/index.ts";
import { readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { home, id } from "../core/config.ts";
import type { Store, Run, NativeInput } from "../core/db.ts";

export function base(r: Run) {
  if (!r.attempt || !/^[\w-]+$/.test(r.attempt))
    throw Error("Invalid run handle");
  return join(home, "workers", r.attempt);
}
export function read<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function change(
  db: Store,
  input: NativeInput,
  status: NativeInput["status"],
  reason?: string,
) {
  if (status === input.status) return;
  db.put("inputs", { ...input, status, reason });
  correction(db, { ...input, status });
  db.event("input." + status, input.id);
  if (status === "unknown" || status === "rejected") {
    db.entry(
      input.subject,
      status === "unknown" ? "Needs review" : "Not delivered",
      reason!,
      input.run,
      input.id,
    );
    if (db.run(input.run).notify)
      db.entry(
        "main",
        db.subject(input.subject).title,
        reason!,
        input.run,
        input.id,
      );
  }
}

// Never retry a write. A connection can race worker startup before any bytes have been sent.
function send(db: Store, input: NativeInput, deadline: number) {
  if (!db.db.isOpen) return;
  const stored = db.db
    .prepare("SELECT body FROM inputs WHERE id=?")
    .get(input.id);
  if (!stored || JSON.parse(String(stored.body)).status !== "sending") return;
  const run = db.run(input.run);
  const fail = (unknown: boolean) => {
    if (!db.db.isOpen) return;
    const current = db.get<NativeInput>("inputs", input.id);
    if (current.status === "sending")
      db.tx(() =>
        change(
          db,
          input,
          unknown ? "unknown" : "rejected",
          unknown
            ? "Connection lost after sending. Check the original session."
            : "Native input channel unavailable. Message not delivered.",
        ),
      );
  };
  if (run.status !== "running" || run.attempt !== input.attempt || run.cancel)
    return fail(false);
  let sent = false;
  const sock = createConnection(base(run) + ".sock");
  sock.on("connect", () => {
    sent = true;
    sock.end(
      JSON.stringify({ commandId: input.id, prompt: input.text }) + "\n",
    );
  });
  sock.on("error", (e: NodeJS.ErrnoException) => {
    if (!sent && e.code === "ENOENT" && Date.now() < deadline) {
      setTimeout(() => send(db, input, deadline), 30).unref();
    } else fail(sent);
  });
}

export function append(
  db: Store,
  r: Run,
  text: string,
  notify: boolean,
  catalog = new Architects(),
) {
  const input: NativeInput = {
    id: id(),
    subject: r.subject,
    run: r.id,
    text,
    attempt: r.attempt,
    status: "sending",
  };
  if (notify) {
    r.notify = true;
    db.put("runs", r);
  }
  db.put("inputs", input);
  correction(db, input);
  db.entry(r.subject, "You", text, r.id, input.id);
  const live =
    r.status === "running" &&
    r.attempt &&
    !r.cancel &&
    catalog.get(db.subject(r.subject).adapter).capabilities.liveAppend;
  if (!live)
    change(
      db,
      input,
      "rejected",
      "Session cannot receive input. Message not delivered.",
    );
  else setImmediate(() => send(db, input, Date.now() + 1500));
  return {
    runId: r.id,
    subjectId: r.subject,
    inputId: input.id,
    delivery: live ? ("sending" as const) : ("rejected" as const),
  };
}
export function reconcile(db: Store, r: Run, ended: boolean, lost = false) {
  const pending = db.db
    .prepare(
      "SELECT body FROM inputs WHERE json_extract(body,'$.attempt')=? AND json_extract(body,'$.status') NOT IN ('completed','rejected')",
    )
    .all(r.attempt!);
  if (!pending.length) return false;
  let unresolved = false;
  const states = read<Record<string, NativeInput["status"]>>(
    base(r) + ".inputs",
  );
  for (const row of pending) {
    const input: NativeInput = JSON.parse(String(row.body));
    const state = states?.[input.id];
    if (state === "completed" || state === "rejected")
      change(
        db,
        input,
        state,
        state === "rejected" ? "Native session rejected the input" : undefined,
      );
    else if (ended && states && !state)
      change(db, input, "rejected", "CLI exited before delivery");
    else if (lost || ended || state === "unknown") {
      unresolved = true;
      change(
        db,
        input,
        "unknown",
        "Missing final input receipt. Check the original session.",
      );
    } else if (state === "queued" || state === "started")
      change(db, input, state);
  }
  return unresolved;
}
