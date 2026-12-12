import type { Run } from "../core/db.ts";
import { claude } from "../adapters/claude.ts";

export type Spec = {
  adapter: string;
  model?: string;
  executor?: { command: string; args: string[] };
  instructions?: string;
  session: string;
  resume: boolean;
  prompt: string;
  timeoutMs: number;
  commandId: string;
};
export type Outcome = {
  result: string;
  error?: string;
  unconfirmed?: boolean;
  issue?: Run["issue"];
  usage?: unknown;
  context?: number;
  question?: string;
  delegate?: { category: string; task: string };
  commandIds?: string[];
  replies?: { commandIds: string[]; text: string }[];
};

export type Receipt =
  "queued" | "started" | "completed" | "unknown" | "rejected";
export type Update =
  | { type: "receipt"; id: string; state: Receipt }
  | { type: "progress"; text: string }
  | { type: "reply"; commandIds?: string[]; outcome: Outcome };

export interface Invocation {
  bin: string;
  args: string[];
  input(id: string, prompt: string): string;
  read(line: string): Update | undefined;
  cancel: NodeJS.Signals;
}

export interface ArchitectAdapter {
  id: string;
  capabilities: { liveAppend: boolean; resume: boolean };
  open(spec: Spec): Invocation;
}

export function registry(...modules: ArchitectAdapter[]) {
  const registered = new Map<string, ArchitectAdapter>();
  for (const module of modules) {
    if (registered.has(module.id))
      throw Error("Duplicate architect adapter " + module.id);
    registered.set(module.id, module);
  }
  return (spec: Spec) => {
    const adapter = registered.get(spec.adapter);
    if (!adapter) throw Error("Unknown architect adapter " + spec.adapter);
    if (spec.resume && !adapter.capabilities.resume)
      throw Error("Architect does not support session resume");
    return { ...adapter.open(spec), live: adapter.capabilities.liveAppend };
  };
}
export const architect = registry(claude);
