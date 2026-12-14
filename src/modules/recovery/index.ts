import { identity, id } from "../../core/config.ts";
import type { Run, Store } from "../../core/db.ts";
import { finish } from "../sessions/index.ts";
import { excerpt } from "../../contracts/work.ts";
export function alive(process?: { pid?: number; birth?: string }) {
  return (
    !!process?.pid && !!process.birth && identity(process.pid) === process.birth
  );
}

export function childGroupAlive(child?: { pid?: number; birth?: string }) {
  if (!child?.pid || child.pid < 2) return false;
  const current = identity(child.pid);
  if (current) return !child.birth || current === child.birth;
  // A detached CLI can leave the process group running after its leader exits.
  try {
    process.kill(-child.pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export function awaitingResult(r: Run) {
  return (
    r.status === "uncertain" &&
    !!r.attempt &&
    (r.issue === "worker_lost" || r.issue === "launch_failed")
  );
}

export function collect(db: Store, child: Run) {
  const parent = db.run(child.parent!);
  if (parent.status !== "delegated" || parent.child !== child.id) return;
  if (parent.cancel || child.cancel)
    return finish(db, parent, "cancelled", "Delegation cancelled");
  if (child.status === "completed") {
    parent.review = JSON.stringify({
      category: child.category,
      resumable: !!child.executorSession,
      task: excerpt(child.text, 32000),
      report: child.result && excerpt(child.result.slice(-6000), 6000),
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
}
