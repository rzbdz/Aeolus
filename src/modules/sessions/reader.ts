import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import type { DelegationTool } from "../../contracts/architect.ts";
import type { Work } from "../../contracts/work.ts";

// The client supplies only a position and offset. Scope comes from the daemon,
// and is checked again in one read snapshot, including the attempt lifetime.
export function evidence(
  tool: DelegationTool,
  position: number,
  offset: number,
) {
  const { subject, attempt } = tool.evidence!;
  const db = new DatabaseSync(join(dirname(tool.file), "..", "state.sqlite"), {
    readOnly: true,
  });
  try {
    const row = db
      .prepare(
        `SELECT w.body FROM attempts a
      JOIN runs r ON r.id=json_extract(a.body,'$.run')
      JOIN subjects s ON s.id=json_extract(r.body,'$.subject')
      JOIN work w ON w.subject=s.id
      WHERE s.id=? AND a.id=? AND w.position=? AND w.position<=json_extract(a.body,'$.packet.through')
      AND json_extract(a.body,'$.packet.generation')=json_extract(s.body,'$.generation')
      AND json_extract(r.body,'$.status')='running' AND json_extract(r.body,'$.attempt')=a.id
      AND json_extract(r.body,'$.cancel') IS NOT 1 AND json_extract(a.body,'$.finished') IS NULL`,
      )
      .get(subject, attempt, position);
    if (!row) throw Error("Evidence unavailable");
    const entry: Work = JSON.parse(String(row.body));
    const { origin, kind, outcome, operation, text } = entry;
    const page = text.slice(offset, offset + 2048);
    return {
      position,
      origin,
      kind,
      outcome,
      operation,
      offset,
      text: page,
      next:
        offset + page.length < text.length ? offset + page.length : undefined,
    };
  } finally {
    db.close();
  }
}
