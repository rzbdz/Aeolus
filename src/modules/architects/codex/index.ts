import type { ArchitectModule } from "../../../contracts/architect.ts";
import { codex } from "./adapter.ts";
import { readCodex } from "./quota.ts";
export default { ...codex, readQuota: readCodex } satisfies ArchitectModule;
