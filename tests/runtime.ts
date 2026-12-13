import { Dispatcher } from "../src/control/dispatcher.ts";
import * as sessions from "../src/modules/sessions/index.ts";
import * as recovery from "../src/modules/recovery/index.ts";
import { Architects } from "../src/modules/architects/index.ts";
import { Handoffs } from "../src/modules/handoff/index.ts";
import { Quotas } from "../src/modules/quota/index.ts";
import type { Config } from "../src/core/config.ts";
import type { Store } from "../src/core/db.ts";
export function testDispatcher(db: Store, cfg: Config) {
  const architects = new Architects();
  return Object.assign(
    new Dispatcher(db, cfg, architects, sessions, recovery),
    {
      quotas: new Quotas(undefined, architects),
      handoffs: new Handoffs(architects),
    },
  );
}
