import type { Config } from "../core/config.ts";
import type { Store, Subject, Run, NativeInput, Entry } from "../core/db.ts";
import { rotate, projected } from "./session.ts";
import type { Quotas } from "./quota.ts";

// Only the availability read is asynchronous. The dispatcher rechecks current
// run, cancellation and workspace ownership on every tick before committing.
export class Handoffs {
  private checks = new Map<string, boolean>();
  prune(active: Run[]) {
    for (const key of this.checks.keys())
      if (!active.some((r) => r.id === key && r.status === "queued"))
        this.checks.delete(key);
  }
  prepare(db: Store, cfg: Config, quotas: Quotas, s: Subject, r: Run) {
    if (r.parent || r.handoff) return true;
    if (
      !r.handoffPending &&
      (!cfg.architect.autoHandoff ||
        quotas.current(s.adapter).state !== "exhausted")
    )
      return true;
    if (!cfg.architect.autoHandoff)
      throw Error("Quota exhausted. Automatic handoff disabled.");
    const from = s.adapter,
      to = from === "claude" ? "codex" : "claude";
    if (!r.handoffPending) {
      r.handoffPending = true;
      db.put("runs", r);
      db.event("run.quota_blocked", r.id);
    }
    if (to === "codex" && !this.checks.has(r.id)) {
      this.checks.set(r.id, false);
      void quotas
        .refresh(cfg)
        .catch(() => {
          quotas.record("codex", {
            state: "unknown",
            checkedAt: Date.now(),
            windows: [],
          });
        })
        .then(() => {
          if (this.checks.has(r.id)) this.checks.set(r.id, true);
        });
      return false;
    }
    if (this.checks.get(r.id) === false) return false;
    this.checks.delete(r.id);
    const state = quotas.current(to).state;
    if (state !== "available")
      throw Error(
        `${from} quota exhausted. ${to} availability: ${state}. No handoff.`,
      );
    db.tx(() => {
      const session = s.session;
      rotate(db, s);
      s.adapter = to;
      s.model =
        to === cfg.architect.adapter ? (cfg.architect.model ?? null) : null;
      r.handoff = { from, to, session, attempt: r.attempt, at: Date.now() };
      r.handoffPending = undefined;
      // Validate before committing the switch. Keep active requests out of the session seed.
      const context = checkpoint(db, r, s);
      if (projected(context) > (cfg.contextWindow ?? 64000) * 0.8)
        throw Error("Quota handoff exceeds the architect context limit.");
      db.put("subjects", s);
      db.put("runs", r);
      db.entry(
        s.id,
        "Architect handoff",
        `${from} → ${to} · quota exhausted`,
        r.id,
      );
      if (r.notify)
        db.entry("main", s.title, `${from} → ${to} · quota exhausted`, r.id);
      db.event("run.architect_changed", r.id);
    });
    return true;
  }
}

export function checkpoint(db: Store, r: Run, s: Subject) {
  const entries = db
    .all<Entry>("entries")
    .filter((e) => e.subject === s.id && e.run === r.id);
  const requests = entries
    .filter(
      (e) =>
        e.role === "You" &&
        (!e.inputId ||
          db.get<NativeInput>("inputs", e.inputId).status === "completed"),
    )
    .map((e) => e.text);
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
