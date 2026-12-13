import type { ArchitectModule } from "../../../contracts/architect.ts";
import { claude } from "./adapter.ts";
import { readClaude } from "./quota.ts";
export default { ...claude, readQuota: readClaude } satisfies ArchitectModule;
