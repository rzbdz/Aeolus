import type { Config } from "../core/config.ts";
import type { Store, Subject, Run, NativeInput, Entry } from "../core/db.ts";
import { rotate, projected } from "./session.ts";
import { enabledAdapters } from "./harness.ts";
import { base, read } from "./inputs.ts";
import type { Quotas, Quota } from "./quota.ts";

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
    const from = s.adapter;
    // A failed attempt must never be replayed as a fresh dispatch after restart.
    // A preflight probe alone does not commit a run to a transfer.
    if (r.handoffPending) {
      if (!cfg.architect.autoHandoff)
        throw Error("Quota exhausted. Automatic handoff disabled.");
      const evidence = read<Quota>(base(r) + ".quota");
      if (evidence) quotas.record(from, evidence);
      if (!evidence || quotas.current(from).state !== "exhausted")
        throw Error("Quota evidence expired. Inspect the failed attempt.");
    } else if (
      !cfg.architect.autoHandoff ||
      quotas.current(from).state !== "exhausted"
    ) {
      this.checks.delete(r.id);
      return true;
    }
    const to = enabledAdapters(cfg).find((a) => a.id !== from)?.id;
    if (!to) throw Error("Quota exhausted. No other architect is enabled.");
    if (quotas.current(to).state === "unknown" && !this.checks.has(r.id)) {
      this.checks.set(r.id, false);
      void quotas
        .refresh(cfg, to)
        .catch(() => {
          quotas.record(to, {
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
