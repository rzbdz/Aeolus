import { startDaemon } from "./bootstrap/daemon.ts";
import { mkdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { config, home } from "./core/config.ts";
process.umask(0o077);
mkdirSync(join(home, "workers"), { recursive: true, mode: 0o700 });
if (
  lstatSync(home).uid !== process.getuid?.() ||
  !lstatSync(home).isDirectory() ||
  lstatSync(home).mode & 0o077
)
  throw Error("AEOLUS_HOME must be private (0700)");
const daemon = await startDaemon(config());
async function stop() {
  await daemon.stop();
  // Detached workers keep their process groups and publish results for recovery.
  process.exit(0);
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
