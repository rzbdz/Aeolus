import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { EventEmitter, once } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { spawnSync } from "node:child_process";
import childProcess from "node:child_process";
import net from "node:net";
import { setImmediate as flush } from "node:timers/promises";
import type { NativeInput, Run, Subject } from "../src/core/db.ts";

const root = mkdtempSync("/tmp/ae-fault-");
const home = root + "/state";
process.env.AEOLUS_HOME = home;
process.env.AEOLUS_CONFIG = root + "/config/config.json";
mkdirSync(home + "/workers", { recursive: true, mode: 0o700 });
mkdirSync(root + "/project");
const { Store } = await import("../src/core/db.ts");
const { Dispatcher } = await import("../src/control/dispatcher.ts");
const { workspace, config, id } = await import("../src/core/config.ts");
const { base, append, reconcile } = await import("../src/control/inputs.ts");
const { rotate, due } = await import("../src/control/session.ts");
after(() => rmSync(root, { recursive: true, force: true }));
function fixture() {
  const db = new Store(),
    d = new Dispatcher(db, config());
  const s: Subject = {
    id: id(),
    title: "test",
    adapter: "claude",
    session: id(),
    turns: 0,
    resume: false,
    ...workspace(root + "/project"),
  };
  db.create(s);
  const r: Run = {
    id: id(),
    attempt: id(),
    session: s.session,
    subject: s.id,
    status: "running",
    text: "test",
  };
  db.put("runs", r);
  db.put("attempts", { id: r.attempt!, started: 0 });
  const close = () => {
    if (db.db.isOpen) {
      db.db.exec("DELETE FROM owner");
      db.db.close();
    }
  };
  return { db, s, r, d, close };
}
test("reject a shared state directory before opening any database", () => {
  const dir = root + "/shared";
  mkdirSync(dir);
  chmodSync(dir, 0o755);
  const p = spawnSync(process.execPath, ["src/daemon.ts"], {
    env: { ...process.env, AEOLUS_HOME: dir },
    timeout: 5000,
    encoding: "utf8",
  });
  assert.equal(p.status, 1);
  assert.match(p.stderr, /must be private/);
});
test("only unacknowledged writes turn unknown after connection loss", async (t) => {
  const { db, r, close } = fixture();
  const sockets: EventEmitter[] = [];
  t.mock.method(net, "createConnection", () => {
    const socket = Object.assign(new EventEmitter(), {
      end: (payload: string) => {
        assert.equal(JSON.parse(payload).prompt, "hello");
      },
    });
    sockets.push(socket);
    return socket;
  });
  syncBuiltinESMExports();
  try {
    const send = () => append(db, r, "hello", true).inputId;
    const status = (key: string) => db.get<NativeInput>("inputs", key).status;
    const rejected = send();
    writeFileSync(
      base(r) + ".inputs",
      JSON.stringify({ [rejected]: "rejected" }),
    );
    reconcile(db, r, false);
    const lost = send(),
      accepted = send(),
      pending = send();
    await flush();
    assert.equal(sockets.length, 3);
    for (const s of sockets) s.emit("connect");
    writeFileSync(
      base(r) + ".inputs",
      JSON.stringify({ [accepted]: "completed" }),
    );
    reconcile(db, r, false);
    sockets[0].emit("error", new Error("connection reset"));
    sockets[1].emit("error", new Error("late reset"));
    assert.equal(status(lost), "unknown");
    assert.equal(status(accepted), "completed");
    assert.equal(status(rejected), "rejected");
    assert.equal(status(pending), "sending");
    close();
    sockets[2].emit("error", new Error("after shutdown"));
    await flush();
    assert.equal(sockets.length, 3);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    close();
  }
});
test("a pending question observed during send blocks another writer, legacy reply IDs survive rotation", () => {
  const { db, d, s, r, close } = fixture();
  try {
    assert(!due(s, d.cfg));
    writeFileSync(
      base(r) + ".done",
      JSON.stringify({ question: "continue?", result: "" }),
    );
    const result = d.action("/v1/subjects/" + s.id + "/send", {
      text: "unrelated",
    });
    assert.equal(result.delivery, "rejected");
    assert.equal(db.run(r.id).status, "waiting");
    d.action("/v1/subjects/" + s.id + "/rotate", {});
    assert(db.subject(s.id).rotatePending);
    d.action("/v1/runs/" + r.id + "/cancel", {});
    db.entry(s.id, "Architect", "earlier", r.id, "legacy");
    rotate(db, s);
    assert.deepEqual(JSON.parse(s.seed!).earlierReplies[0].commandIds, [
      "legacy",
    ]);
    assert.throws(
      () => d.start({ ...r, parent: id(), executor: "removed" }, s),
      /Executor not configured/,
    );
  } finally {
    close();
  }
});
test("worker spawn and stdin faults cannot release an outstanding write claim", async (t) => {
  const { db, d, s, r, close } = fixture();
  const fake = Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), { end() {} }),
    unref() {},
  });
  t.mock.method(childProcess, "spawn", () => fake);
  syncBuiltinESMExports();
  try {
    d.start(r, s);
    fake.emit("error", new Error("spawn failed"));
    fake.stdin.emit("error", new Error("broken pipe"));
    const attempt = db.get<{ id: string; started: number }>(
      "attempts",
      r.attempt!,
    );
    db.put("attempts", { ...attempt, started: 0 });
    d.observe(r);
    assert.equal(db.run(r.id).status, "uncertain");
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    close();
  }
});

test("a zombie process cannot hold the daemon or worker identity", async () => {
  const { spawn } = await import("node:child_process");
  const { identity } = await import("../src/core/config.ts");
  const child = spawn("python3", [
    "-c",
    `
import os,sys
pid=os.fork()
if not pid: os._exit(0)
try:
 os.waitid(os.P_PID,pid,os.WEXITED|os.WNOWAIT)
 print(pid,flush=True)
 sys.stdin.read()
finally:
 os.waitpid(pid,0)
`,
  ]);
  const exit = once(child, "close");
  try {
    const [data] = await once(child.stdout, "data");
    assert(Number(data) > 0);
    assert.equal(identity(Number(data)), undefined);
  } finally {
    child.stdin.end();
    await exit;
  }
});

test("identical tool calls refresh activity only on new evidence", () => {
  const { db, d, r, close } = fixture();
  try {
    const started = Date.now();
    db.put("attempts", {
      id: r.attempt!,
      started,
      pid: process.pid,
      birth: "stale",
    });
    for (const at of [started, started + 1]) {
      writeFileSync(
        base(r) + ".progress",
        JSON.stringify({ text: "Read", at }),
      );
      d.observe(r);
      assert.equal(db.run(r.id).activityAt, at);
      const seq = db.seq();
      d.observe(r);
      assert.equal(db.seq(), seq);
    }
  } finally {
    close();
  }
});
