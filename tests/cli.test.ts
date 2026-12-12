import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { displayVersion, versionInfo } from "../src/core/version.ts";
import test from "node:test";
import { promisify } from "node:util";

test("CLI sends explicit targets and preserves the original message", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "aeolus-cli-"));
  const requests: unknown[] = [];
  const ids = new Set<string>();
  const server = createServer(async (req, res) => {
    if (req.url === "/v1/runs/idle") {
      res.end("{}");
      return;
    }
    if (req.url === "/v1/runs/r" && req.method === "GET") {
      res.end(JSON.stringify({ questionId: "q" }));
      return;
    }
    let text = "";
    for await (const part of req) text += part.toString();
    const { requestId, ...message } = JSON.parse(text);
    ids.add(requestId);
    requests.push([req.url, message]);
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((done) =>
    server.listen(join(dir, "aeolusd.sock"), done),
  );
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const cli = (...args: string[]) =>
    promisify(execFile)(process.execPath, [resolve("bin/aeolus"), ...args], {
      cwd: dir,
      env: { HOME: dir, AEOLUS_HOME: dir },
    });
  await assert.rejects(cli("new", "unspecified"), /new DIR TEXT/);
  await assert.rejects(cli("new", ".", "relative"), /new DIR TEXT/);
  await assert.rejects(cli("ask"), /ask TEXT/);
  await assert.rejects(cli("send", "s"), /send ID TEXT/);
  await assert.rejects(cli("resolve", "r"), /confirmed-stopped/);
  await cli("ask", " follow-up\nverbatim ");
  await cli("new", "~/project A", "fix", "A");
  await cli("new", "/project B", "inspect B");
  await cli("send", "s", "continue");
  await assert.rejects(cli("answer", "idle", "confirm"), /no pending question/);
  await cli("answer", "r", "yes");
  await cli("cancel", "r");
  await cli("rotate", "s");
  await cli("resolve", "r", "--confirmed-stopped");
  assert.deepEqual(requests, [
    ["/v1/mainstage/send", { text: " follow-up\nverbatim " }],
    ["/v1/subjects", { cwd: join(dir, "project A"), text: "fix A" }],
    ["/v1/subjects", { cwd: "/project B", text: "inspect B" }],
    ["/v1/subjects/s/send", { text: "continue" }],
    ["/v1/runs/r/answer", { text: "yes", questionId: "q" }],
    ["/v1/runs/r/cancel", {}],
    ["/v1/subjects/s/rotate", {}],
    ["/v1/runs/r/resolve", { confirmStopped: true }],
  ]);
  assert.equal(ids.size, requests.length);
  assert.ok([...ids].every((id) => typeof id === "string" && id.length > 0));
});

test("CLI boots the private daemon and shuts it down on request", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ae-cli-"));
  const cli = (...args: string[]) =>
    promisify(execFile)(process.execPath, [resolve("bin/aeolus"), ...args], {
      cwd: dir,
      env: { HOME: dir, AEOLUS_HOME: dir, PATH: process.env.PATH },
    });
  t.after(async () => {
    await cli("daemon", "stop").catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });
  await assert.rejects(cli("daemon", "unknown"), /usage/);
  await cli("daemon", "start");
  await cli("daemon", "start");
  assert.deepEqual(JSON.parse((await cli("daemon", "status")).stdout), {
    ok: true,
    ...versionInfo(),
  });
  assert.equal(JSON.parse((await cli("status")).stdout).mainstage, false);
  await assert.rejects(cli("answer", "absent", "no"), /unknown runs/);
  assert.equal(JSON.parse((await cli("daemon", "stop")).stdout).stopping, true);
});

test("terminal launch forwards the socket, preserves exit status and rejects malformed responses", async (t) => {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "ae-tui-"));
  const server = createServer((req, res) =>
    res.end(req.url === "/v1/health" ? '{"ok":true}' : "broken"),
  );
  await new Promise<void>((resolve) =>
    server.listen(join(dir, "aeolusd.sock"), resolve),
  );
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(dir, "tui/target/debug"), { recursive: true });
  // Redirect only the build directory. Exercise the actual CLI with a fake
  // cargo and binary even on checkouts where the TUI has already been built.
  const redirect = join(dir, "terminal.mjs");
  writeFileSync(
    redirect,
    `
    import url from "node:url";
    import {syncBuiltinESMExports} from "node:module";
    const original = url.fileURLToPath;
    url.fileURLToPath = (path,...args) => path.pathname?.endsWith("/tui/")
      ? process.env.HOME + "/tui/" : original(path,...args);
    syncBuiltinESMExports();
  `,
  );
  const cli = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      ["--import", redirect, resolve("bin/aeolus"), ...args],
      { cwd: dir, env: { HOME: dir, AEOLUS_HOME: dir, PATH: dir } },
    );
  const fake = '#!/bin/sh\nprintf "%s %s" "$AEOLUS_SOCKET" "$1"\n';
  await assert.rejects(cli("tui"), /ENOENT/);
  writeFileSync(join(dir, "cargo"), fake, { mode: 0o700 });
  assert.equal((await cli("tui")).stdout, dir + "/aeolusd.sock run");
  writeFileSync(join(dir, "tui/target/debug/aeolus-tui"), fake, {
    mode: 0o700,
  });
  assert.equal((await cli()).stdout, dir + "/aeolusd.sock ");
  await assert.rejects(cli("status"), /SyntaxError/);
  writeFileSync(
    join(dir, "tui/target/debug/aeolus-tui"),
    "#!/bin/sh\nkill -TERM $$\n",
  );
  await assert.rejects(cli(), { code: 1 });
});

test("daemon reports invalid settings in the foreground and fails readiness in the background", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ae-invalid-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { writeFileSync } = await import("node:fs");
  const file = join(dir, "config.json");
  writeFileSync(file, '{"timeoutMs":0}');
  const cli = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      [resolve("bin/aeolus"), "daemon", ...args],
      { cwd: dir, env: { HOME: dir, AEOLUS_HOME: dir, AEOLUS_CONFIG: file } },
    );
  await assert.rejects(cli(), /positive integer/);
  await assert.rejects(cli("start"), /Startup failed/);
});

test("version flags work outside the checkout without starting a daemon", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "aeolus-version-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const flag of ["--version", "-V"]) {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [resolve("bin/aeolus"), flag],
      {
        cwd: dir,
        env: { HOME: dir, AEOLUS_HOME: dir, PATH: process.env.PATH },
      },
    );
    assert.equal(stdout, "aeolus " + displayVersion(versionInfo()) + "\n");
    assert.equal(stderr, "");
  }
  assert.deepEqual(readdirSync(dir), []);
});
