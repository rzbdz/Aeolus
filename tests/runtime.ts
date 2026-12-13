import { Dispatcher } from "../src/control/dispatcher.ts";
import * as sessions from "../src/control/session.ts";
import * as recovery from "../src/control/recovery.ts";
import { Architects } from "../src/modules/architects/index.ts";
import { Handoffs } from "../src/control/handoff.ts";
import { Quotas } from "../src/control/quota.ts";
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
