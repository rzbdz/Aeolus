import type { Run, Store } from "../core/db.ts";
import { id, type Config } from "../core/config.ts";
import { preparePolicy } from "./policy.ts";
import type { Outcome } from "../contracts/architect.ts";
import { finish } from "./session.ts";

export const collaboration = {
  prepare: preparePolicy,
  delegate(
    db: Store,
    parent: Run,
    task: NonNullable<Outcome["delegate"]>,
    cfg: Config,
  ) {
    const targets = parent.policy?.targets;
    const executor =
      targets && Object.hasOwn(targets, task.category)
        ? targets[task.category]
        : undefined;
    const key = JSON.stringify([
      task.category,
      task.task.trim().replace(/\s+/g, " "),
    ]);
    if (
      !executor ||
      !Object.hasOwn(cfg.executors, executor) ||
      parent.history?.includes(key)
    ) {
      parent.questionId = id();
      parent.question =
        executor && parent.history?.includes(key)
          ? "This task was already delegated. Specify a new goal or cancel the run."
          : "The assignment is unavailable. Check the category or cancel and update the configuration.";
      finish(db, parent, "waiting", parent.question);
      return;
    }
    // Changing task descriptions can evade exact duplicate detection.
    if ((parent.consecutiveHandoffs ?? 0) >= 10) {
      parent.questionId = id();
      parent.question =
        "Ten consecutive handoffs. Review the results and specify what remains, or cancel.";
      finish(db, parent, "waiting", parent.question);
      return;
    }
    parent.consecutiveHandoffs = (parent.consecutiveHandoffs ?? 0) + 1;
    const child: Run = {
      id: id(),
      subject: parent.subject,
      parent: parent.id,
      category: task.category,
      executor,
      status: "queued",
      text: task.task,
    };
    parent.history = [...(parent.history ?? []), key];
    parent.status = "delegated";
    parent.child = child.id;
    db.put("runs", parent);
    db.put("runs", child);
    db.entry(parent.subject, "Delegated task", task.task, child.id);
    db.event("delegation.accepted", parent.id);
  },
  collect(db: Store, child: Run) {
    const parent = db.run(child.parent!);
    if (parent.status !== "delegated" || parent.child !== child.id) return;
    if (parent.cancel || child.cancel)
      return finish(db, parent, "cancelled", "Delegation cancelled");
    if (child.status === "completed") {
      parent.review = JSON.stringify({
        category: child.category,
        task: child.text,
        report: child.result?.slice(-6000),
      });
      parent.status = "queued";
      db.put("runs", parent);
      db.event("delegation.review_queued", parent.id);
    } else {
      parent.questionId = id();
      parent.question =
        "Delegation failed: " +
        child.result +
        "\nProvide more information or cancel.";
      finish(db, parent, "waiting", parent.question);
    }
  },
};
