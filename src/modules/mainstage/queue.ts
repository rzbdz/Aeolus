import { publish, withdraw } from "../../core/inbox.ts";
import { estimate, History } from "./context.ts";
import type { Store } from "../../core/db.ts";
import { id, type Config } from "../../core/config.ts";
import { infer, overhead } from "./inference.ts";
import { createModelService } from "../models/index.ts";
import { compile } from "./compiler.ts";
import { Router, type Plan } from "./router.ts";
import type { Exchange } from "./types.ts";

type Result = {
  subjectId?: string;
  runId?: string;
  inputId?: string;
  delivery?: string;
};
type Action = (path: string, body: Record<string, unknown>) => Result;

export class MainStage {
  db: Store;
  cfg: Config;
  action: Action;
  history: History;
  private readonly models: ReturnType<typeof createModelService>;
  constructor(
    db: Store,
    cfg: Config,
    action: Action,
    models = createModelService(),
  ) {
    this.db = db;
    this.cfg = cfg;
    this.action = action;
    this.models = models;
    this.history = new History(db, models);
    db.tx(() => {
      // Original per-directory summaries overlap; rebuild from the raw ledger.
      // Preserve subject links but never import launch paths or profile names.
      const old = db.db
        .prepare(
          `SELECT rowid seq,body FROM exchanges WHERE json_type(body,'$.seq') IS NULL ORDER BY rowid`,
        )
        .all();
      if (old.length) {
        const answers = new Map(
          db
            .all<{ role: string; run: string; text: string }>("entries")
            .filter((e) => e.role === "Console")
            .map((e) => [e.run, e.text]),
        );
        for (const r of old) {
          const { id, text, status, subject } = JSON.parse(String(r.body));
          const x: Exchange = {
            id,
            text,
            status,
            subject,
            seq: Number(r.seq),
            answer: answers.get(id),
            kind: subject ? "dispatch" : "direct",
          };
          db.put("exchanges", x);
          if (status !== "done") this.interrupt(x);
        }
      }
      for (const x of db.pendingExchanges())
        if (x.status === "running") this.interrupt(x);
    });
  }
  interrupt(x: Exchange) {
    this.save(x, {
      kind: "interrupted",
      answer: "Console stopped before completion. The request was not resent.",
    });
  }
  accept(text: string) {
    if (typeof text !== "string" || !text.trim())
      throw Error("Enter a message");
    if (!this.cfg.models?.fast)
      throw Error("Configure models.fast to route new work");
    const seq = Number(
      this.db.db
        .prepare("SELECT coalesce(max(rowid),0)+1 seq FROM exchanges")
        .get()!.seq,
    );
    const x: Exchange = { id: id(), text, seq, status: "queued" };
    this.db.put("exchanges", x);
    this.db.entry("main", "You", text, x.id);
    return { exchangeId: x.id };
  }
  tick() {
    for (const x of this.db.pendingExchanges()) {
      if (x.status !== "queued") continue;
      x.status = "running";
      this.db.put("exchanges", x);
      void this.branch(x)
        .then((plan) => this.merge(x.id, plan))
        .catch((error) => {
          this.merge(x.id, { kind: "failed", answer: String(error) });
        });
    }
  }
  async branch(x: Exchange) {
    const fast = this.cfg.models?.fast;
    if (!fast) throw Error("Configure models.fast");
    if (estimate(x.text) + overhead(fast) > fast.contextWindow - fast.maxTokens)
      throw Error("Input too long. Split the message.");
    const router = new Router(this.db, x);
    const local = router.command();
    if (local) return local;
    const history = await this.history.prepare(
      fast,
      x,
      router.previous,
      router.hints(),
    );
    const result = await infer(this.models, fast, x.text, x.id, history);
    return router.resolve(result);
  }
  merge(exchangeId: string, plan: Plan) {
    const db = this.db;
    if (!db.db.isOpen) return;
    db.tx(() => {
      const x = db.get<Exchange>("exchanges", exchangeId);
      if (x.status !== "running") return;
      if (
        plan.kind === "dispatch" ||
        plan.kind === "cancel" ||
        plan.kind === "answer"
      ) {
        const path =
          plan.kind === "dispatch"
            ? plan.subject
              ? "/v1/subjects/" + plan.subject + "/send"
              : "/v1/subjects"
            : "/v1/runs/" + plan.run + "/" + plan.kind;
        const body =
          plan.kind === "dispatch"
            ? {
                text: compile(db, plan.sources!, plan.prior, plan.refs),
                ...(!plan.subject ? { cwd: plan.cwd, title: plan.title } : {}),
              }
            : plan.kind === "answer"
              ? {
                  text: db.run(plan.run!).form
                    ? x.text.trim().replace(/^answer\s+\S+\s+/, "")
                    : x.text,
                  questionId: plan.questionId,
                }
              : {};
        // Claim the whole source chain and the action receipt atomically.
        // A duplicate clarification must never create a second subject.
        const result: Result = db.once(
          "ms:" + x.id,
          JSON.stringify({ path, body }),
          () => {
            if (plan.sources?.length && plan.sources.length > 1) {
              const used = db
                .all<Exchange>("exchanges")
                .some(
                  (p) =>
                    p.kind === "dispatch" &&
                    p.sources?.some((id) => plan.sources!.includes(id)),
                );
              if (used)
                throw Error(
                  "Request already accepted. Continue in the original subject.",
                );
            }
            return this.action(path, body);
          },
        );
        x.inputId = result.inputId;
        plan.run = result.runId ?? plan.run;
        plan.subject = result.subjectId ?? plan.subject;
        plan.answer =
          plan.kind === "cancel"
            ? "Cancellation requested. Waiting for confirmation."
            : result.delivery === "rejected"
              ? "Not delivered. Check the subject status."
              : result.delivery === "sending"
                ? "Sending. Waiting for a native receipt."
                : plan.kind === "answer"
                  ? "Answer accepted."
                  : "Dispatched · " +
                    db.subject(plan.subject!).title +
                    " · Press Enter to view";
      }
      this.save(x, plan);
    });
  }
  save(
    x: Exchange,
    { kind, answer, subject, run, clarify, sources, prior, candidates }: Plan,
  ) {
    const completed: Exchange = {
      ...x,
      kind,
      answer,
      subject: subject ?? x.subject,
      run,
      clarify,
      candidates,
      sources,
      prior,
      status: "done",
    };
    this.db.put("exchanges", completed);
    const key = this.db.entry("main", "Console", answer!, x.id);
    if (kind === "dispatch") {
      for (const source of sources ?? []) withdraw(this.db, source);
    }
    if (
      kind === "direct" ||
      kind === "failed" ||
      kind === "interrupted" ||
      kind === "clarify"
    ) {
      publish(this.db, {
        id: key,
        source: x.id,
        subject: "main",
        text: answer!,
        kind:
          kind === "direct"
            ? "unread"
            : kind === "clarify"
              ? "question"
              : "review",
      });
    }
  }
}
