import { createHash } from "node:crypto";
import { excerpt, type Observation } from "../../contracts/work.ts";
import type { Update } from "../../contracts/architect.ts";

// Never copy an entire native frame, command, reasoning block or tool result.
export function observations() {
  let notify: ((event: Update) => void) | undefined;
  function send(event: Observation) {
    notify?.({ type: "observation", event });
  }
  return {
    bind(emit: (event: Update) => void) {
      notify = emit;
    },
    statement(kind: "plan" | "finding", id: unknown, value: unknown) {
      if (typeof value !== "string" || !value.trim()) return;
      const hash = createHash("sha256")
        .update(String(id))
        .update(value)
        .digest("hex");
      send({ kind, source: kind + ":" + hash, text: value });
    },
    tool(
      id: unknown,
      outcome: NonNullable<Observation["outcome"]>,
      name: string,
      path?: unknown,
      mayWrite?: boolean,
    ) {
      if (
        typeof id !== "string" ||
        !/^[\w.:-]{1,160}$/.test(id) ||
        excerpt(id) !== id
      ) {
        send({
          kind: "gap",
          source: "missing-tool-id",
          text: "Cannot correlate a tool operation. Verify its outcome.",
        });
        return;
      }
      const text =
        name.slice(0, 128) +
        (typeof path === "string" ? " " + path.slice(0, 512) : "");
      send({
        kind: "tool",
        operation: id,
        mayWrite,
        outcome,
        source: "tool:" + id + (outcome === "started" ? ":start" : ":result"),
        text,
      });
    },
  };
}
