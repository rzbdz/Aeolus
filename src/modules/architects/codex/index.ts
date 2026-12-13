import type { ArchitectModule } from "../../../contracts/architect.ts";
import { codex } from "./adapter.ts";
import { readCodex } from "./quota.ts";
export default {
  ...codex,
  readQuota: (cfg, signal) => readCodex(cfg, undefined, signal),
} satisfies ArchitectModule;
