import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import type { Config } from "../src/core/config.ts";
import type { Run } from "../src/core/db.ts";
import { Executors, executors } from "../src/modules/executors/index.ts";
import { pi } from "../src/modules/executors/pi/index.ts";

const root = mkdtempSync("/tmp/aeolus-executors-");
after(() => rmSync(root, { recursive: true, force: true }));
process.env.AEOLUS_HOME = join(root, "state");
process.env.AEOLUS_CONFIG = join(root, "config", "config.json");
mkdirSync(process.env.AEOLUS_HOME);
const { Store } = await import("../src/core/db.ts");
const { collaboration } = await import("../src/modules/delegation/index.ts");
const { testDispatcher } = await import("./runtime.ts");
const options = { adapter: "pi" };
const cfg: Config = {
  dir: root,
  architect: { adapter: "claude" },
  executors: { worker: options },
};

test("the executor catalog loads only registered adapters and preserves command aliases", () => {
  assert.throws(() => new Executors([pi, pi]), /Duplicate/);
  assert.throws(() => executors.get({ adapter: "unregistered" }), /Unknown/);
  assert.equal(
    new Executors([{ ...pi, id: "sample" }]).get({
      adapter: "sample",
    }).id,
    "sample",
  );
  for (const o of [
    { ...options, model: "reasoning" },
    { ...options, model: "x" },
    { ...options, command: "/bin/sh" },
    { command: "/bin/test", args: [], extra: true },
  ]) {
    assert.throws(() => executors.get(o));
  }
  assert.equal(
    executors.get({ command: "/bin/true", args: [] }).resumable,
    false,
  );
});
test("Pi reads only its private profile and never rewrites it", () => {
  const run = {
    id: "run",
    executor: "worker",
    executorSession: "session",
  } as Run;
  const dir = join(root, "executors/pi/worker");
  const launch = () => pi.launch(options, run, root);
  const binding = () => executors.binding("worker", options, root);
  const missing = binding();
  assert.throws(launch, /settings.json/);
  mkdirSync(dir, { recursive: true });
  const settings = join(dir, "settings.json");
  for (const entry of [
    {},
    { defaultProvider: "bad/" },
    { defaultProvider: "test" },
    { defaultProvider: "test", defaultModel: " " },
    { defaultProvider: "test", defaultModel: " x" },
  ]) {
    writeFileSync(settings, JSON.stringify(entry));
    assert.throws(launch, /defaultModel/);
  }
  writeFileSync(
    settings,
    JSON.stringify({ defaultProvider: "test", defaultModel: "worker" }),
  );
  const builtin = binding();
  assert.notEqual(builtin, missing);
  const file = join(dir, "models.json");
  writeFileSync(file, "{}");
  const original = binding();
  assert.notEqual(original, builtin);
  const first = launch();
  assert.equal(first.command, "pi");
  assert(first.args.includes("--session-id"));
  assert(first.args.includes(dir));
  assert(first.args.includes(join(dir, "sessions")));
  assert(first.args.includes("test/worker"));
  assert.equal(readFileSync(file, "utf8"), "{}");
  assert(!("env" in first));
  run.executorResume = true;
  assert(launch().args.includes("--session"));
  writeFileSync(
    settings,
    JSON.stringify({ defaultProvider: "test", defaultModel: "changed" }),
  );
  assert.notEqual(binding(), original);
  assert(launch().args.includes("test/changed"));
});
test("a revision can reuse only the last completed matching child of its own parent", (t) => {
  const db = new Store();
  t.after(() => db.db.close());
  const subject = {
    id: "subject",
    adapter: "claude",
    title: "Review",
    session: "s",
    turns: 0,
    resume: false,
    cwd: root,
    key: root,
  };
  db.create(subject);
  const parent = db.run(db.enqueue(subject, "review").runId);
  parent.policy = {
    required: false,
    targets: { code: "worker", test: "worker" },
    instructions: "rules",
  };
  const send = (category: string, task: string, resume = false) =>
    collaboration.delegate(db, parent, { category, task, resume }, cfg);
  send("code", "first", true);
  assert.equal(parent.status, "waiting");
  send("code", "first");
  const child = db.run(parent.child!);
  assert(child.executorSession);
  send("code", "not ready", true);
  assert.equal(parent.status, "waiting");
  db.put("runs", { ...child, status: "completed" } as Run);
  send("test", "wrong category", true);
  assert.equal(parent.status, "waiting");
  Object.defineProperty(cfg, "models", {
    get() {
      throw Error("Unexpected console model access");
    },
  });
  send("code", "revision", true);
  const revision = db.run(parent.child!);
  assert.equal(revision.executorSession, child.executorSession);
  assert(revision.executorResume);
  send("code", "fresh work");
  assert.notEqual(db.run(parent.child!).executorSession, child.executorSession);
  const dispatcher = testDispatcher(db, cfg);
  dispatcher.collaboration = collaboration;
  const profile = join(process.env.AEOLUS_HOME!, "executors/pi/worker");
  mkdirSync(profile, { recursive: true });
  writeFileSync(
    join(profile, "settings.json"),
    JSON.stringify({ defaultProvider: "new", defaultModel: "model" }),
  );
  assert.throws(
    () => dispatcher.start(revision, subject),
    /configuration changed/,
  );
});
