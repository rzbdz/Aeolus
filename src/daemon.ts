import { MainStage } from "./mainstage/queue.ts";
import { collaboration } from "./control/delegation.ts";
import { mkdirSync, chmodSync, unlinkSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { config, home, socket } from "./core/config.ts";
import { Store } from "./core/db.ts";
import { Dispatcher } from "./control/dispatcher.ts";
import { api } from "./server/http.ts";
process.umask(0o077);
mkdirSync(join(home, "workers"), { recursive: true, mode: 0o700 });
if (
  lstatSync(home).uid !== process.getuid?.() ||
  !lstatSync(home).isDirectory() ||
  lstatSync(home).mode & 0o077
)
  throw Error("AEOLUS_HOME must be private (0700)");
const cfg = config(),
  db = new Store(),
  d = new Dispatcher(db, cfg);
d.collaboration = collaboration;
d.stage = new MainStage(db, cfg, (path, b) => d.action(path, b, true));
if (lstatSync(socket, { throwIfNoEntry: false })?.isSocket())
  unlinkSync(socket);
const server = api(d);
d.tick();
server.listen(socket, () => chmodSync(socket, 0o600));
const timer = setInterval(() => d.tick(), 180);
function stop() {
  clearInterval(timer);
  server.close();
  server.closeAllConnections();
  db.db.close();
  // In-flight model requests have no writes outside this process. A replacement
  // daemon resolves their persisted "running" receipts as interrupted.
  process.exit(0);
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
