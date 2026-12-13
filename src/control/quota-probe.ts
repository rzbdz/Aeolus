import { spawn } from "node:child_process";
import { initialize, initialized } from "../adapters/codex.ts";
import { home, type Config } from "../core/config.ts";

import { codexQuota, claudeUsage, unknown, type Quota } from "./quota-data.ts";
const control = (id: string, subtype: string) =>
  JSON.stringify({
    type: "control_request",
    request_id: id,
    request: { subtype },
  }) + "\n";

export function readClaude(cfg: Config, timeout = 8000) {
  return probe(cfg, "claude", timeout);
}
export function readCodex(cfg: Config, timeout = 3000) {
  return probe(cfg, "codex", timeout);
}

// No thread or model is started by this connection. Discard all account metadata.
function probe(
  cfg: Config,
  adapter: "claude" | "codex",
  timeout: number,
): Promise<Quota> {
  return new Promise((resolve) => {
    const env = { ...process.env };
    for (const name of cfg.models?.secretNames ?? []) delete env[name];
    const claude = adapter === "claude";
    const args = claude
      ? [
          "-p",
          "--verbose",
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--no-session-persistence",
          "--strict-mcp-config",
        ]
      : ["app-server", "--listen", "stdio://"];
    const child = spawn(adapter, args, {
      cwd: home,
      env,
      stdio: ["pipe", "pipe", "ignore"],
      detached: true,
    });
    let raw = "",
      settled = false,
      ready = false;
    const timer = setTimeout(() => finish(unknown()), timeout);
    function finish(value: Quota) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdin.destroy();
      if (child.pid)
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
      resolve(value);
    }
    const unavailable = () => finish(unknown());
    child.on("error", unavailable).on("close", unavailable);
    child.stdin.on("error", unavailable);
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) return unavailable();
      let i;
      while (!settled && (i = raw.indexOf("\n")) >= 0) {
        const line = raw.slice(0, i);
        raw = raw.slice(i + 1);
        let e;
        try {
          e = JSON.parse(line);
        } catch {
          continue;
        }
        if (claude) {
          const response = e?.response;
          if (
            e?.type !== "control_response" ||
            response?.request_id !== (ready ? "quota" : "init")
          )
            continue;
          if (response.subtype !== "success") return unavailable();
          if (ready) return finish(claudeUsage(response.response));
          ready = true;
          child.stdin.write(control("quota", "get_usage"));
          continue;
        }
        if (e?.method) continue;
        if (!ready && e?.id === "init") {
          if (!e.result) return unavailable();
          ready = true;
          child.stdin.write(
            initialized() +
              JSON.stringify({
                id: "quota",
                method: "account/rateLimits/read",
              }) +
              "\n",
          );
        } else if (ready && e?.id === "quota") finish(codexQuota(e.result));
      }
    });
    child.stdin.write(claude ? control("init", "initialize") : initialize());
  });
}
