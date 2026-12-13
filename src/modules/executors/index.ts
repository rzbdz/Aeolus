import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import type {
  ExecutorConfig,
  ExecutorModule,
} from "../../contracts/executor.ts";
import { pi } from "./pi/index.ts";

const command: ExecutorModule = {
  id: "command",
  resumable: false,
  validate(o) {
    if (
      typeof o.command !== "string" ||
      !isAbsolute(o.command) ||
      !Array.isArray(o.args) ||
      !o.args.every((x) => typeof x === "string") ||
      Object.keys(o).some((k) => !["adapter", "command", "args"].includes(k))
    )
      throw Error(
        "An executor needs an absolute command path and an argument array",
      );
  },
  launch(o) {
    return { command: o.command as string, args: o.args as string[] };
  },
};

// The catalog contains code-owned modules only. User aliases are data.
export class Executors {
  private modules = new Map<string, ExecutorModule>();
  constructor(modules: ExecutorModule[] = [command, pi]) {
    for (const m of modules) {
      if (this.modules.has(m.id)) throw Error("Duplicate executor adapter");
      this.modules.set(m.id, m);
    }
  }
  binding(alias: string, options: ExecutorConfig, home: string) {
    const fingerprint = this.get(options).fingerprint?.(alias, home);
    return createHash("sha256")
      .update(JSON.stringify([alias, options, fingerprint]))
      .digest("hex");
  }
  get(options: ExecutorConfig) {
    const m = this.modules.get(options.adapter ?? "command");
    if (!m) throw Error("Unknown executor adapter");
    m.validate(options);
    return m;
  }
}
export const executors = new Executors();
