import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import type { DelegationTool, Outcome } from "../../contracts/architect.ts";

export function stdio(tool: DelegationTool) {
  return {
    command: process.execPath,
    args: [
      fileURLToPath(new URL("./mcp.ts", import.meta.url)),
      JSON.stringify(tool),
    ],
  };
}

// The server can stage work but never runs it. Only a clean architect exit
// allows the worker to include this request in its final atomic receipt.
export function staged(tool: DelegationTool): NonNullable<Outcome["delegate"]> {
  const { category, task, resume } = JSON.parse(
    readFileSync(tool.file, "utf8"),
  );
  if (
    !tool.categories.includes(category) ||
    typeof task !== "string" ||
    !task.trim() ||
    task.length > 32000 ||
    (resume !== undefined && typeof resume !== "boolean")
  )
    throw Error("Invalid delegation receipt");
  return { category, task, resume, jobId: tool.jobId };
}
