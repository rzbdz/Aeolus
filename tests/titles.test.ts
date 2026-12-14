import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import { call, consoleFixture, project } from "./console-fixture.ts";
import type { Subject } from "../src/core/db.ts";
import type { Inference } from "../src/contracts/model.ts";

const { finish } = await import("../src/modules/sessions/index.ts");
const { validTitle } = await import("../src/modules/mainstage/titles.ts");
const { prompt } = await import("../src/modules/models/native/protocol.ts");

function subject(title = "Provisional"): Subject {
  return {
    id: crypto.randomUUID(),
    title,
    adapter: "claude",
    turns: 0,
    cwd: project,
    key: project,
    resume: true,
    session: crypto.randomUUID(),
  };
}

test("provisional titles cannot leak credentials or add lines to a confirmation", async (t) => {
  const f = consoleFixture(t, ({ text }, exchangeId) =>
    call("dispatch_to_subject", {
      exchangeId,
      newTopic: {
        title: text.startsWith("Start")
          ? "Review\ntoken=sample\u202E end"
          : "\u202E",
        cwd: project,
      },
    }),
  );
  const first = await f.ask("Start in " + project);
  assert.equal(f.db.subject(first.subject!).title, "Review [redacted] end");
  const empty = await f.ask("Open " + project);
  assert.equal(f.db.subject(empty.subject!).title, "New conversation");
});

test("automatic naming samples one goal and result without blocking dispatch or repeating", async (t) => {
  const gate = Promise.withResolvers<Inference>();
  const f = consoleFixture(t, (request, exchangeId) => {
    if (request.kind === "title") return gate.promise;
    if (request.text === "General question") return { text: "Direct reply" };
    return call("dispatch_to_subject", {
      exchangeId,
      newTopic: { title: "Provisional", cwd: project },
    });
  });
  const first = await f.ask(
    "Inspect " + project + " token=test-secret " + "r".repeat(800),
  );
  const s = f.db.subject(first.subject!);
  assert.equal(s.naming, "awaiting");
  const run = f.db.run(first.run!);
  finish(f.db, run, "failed", "failed run");
  f.stage.tick();
  assert.equal(f.requests.length, 1);
  const child = { ...run, id: "child", parent: run.id };
  finish(f.db, child, "completed", "child result");
  f.stage.tick();
  assert.equal(f.requests.length, 1);
  const second = f.db.enqueue(s, "New task", true);
  const r = f.db.run(second.runId);
  finish(f.db, r, "completed", "Visible result " + "b".repeat(800));
  f.stage.tick();
  f.stage.tick();
  assert.equal((await f.ask("General question")).kind, "direct");
  const titles = f.requests.filter((req) => req.kind === "title");
  assert.equal(titles.length, 1);
  const [title] = titles;
  assert.deepEqual(title.tools, []);
  assert.equal(title.history, "");
  assert(title.text.length < 1050);
  assert.match(title.text, /Inspect/);
  assert.match(title.text, /Visible result/);
  assert.doesNotMatch(
    title.text,
    /test-secret|failed run|child result|General question/,
  );
  assert.match(prompt(title).system, /title as a direct answer/);
  assert.equal(f.db.subject(s.id).naming, "running");
  const nextSession = crypto.randomUUID();
  f.db.put("subjects", { ...f.db.subject(s.id), session: nextSession });
  gate.resolve({ text: "Parser analysis" });
  await settle();
  const updated = f.db.subject(s.id);
  assert.equal(updated.title, "Parser analysis");
  assert.equal(updated.session, nextSession);
  assert.equal(updated.naming, "generated");
  assert.equal(
    f.db.snapshot().entries.find((e) => e.subject === "main" && e.run === r.id)!
      .role,
    updated.title,
  );
  f.restart();
  const next = f.db.enqueue(updated, "More");
  finish(f.db, f.db.run(next.runId), "completed", "Later report");
  f.stage.tick();
  assert.equal(f.requests.filter((r) => r.kind === "title").length, 1);
});

test("a failed or interrupted automatic title never starts a retry or a historical backfill", async (t) => {
  const f = consoleFixture(t, async (r) => {
    if (r.text.includes("Busy")) return new Promise<never>(() => {});
    if (r.text.includes("Invalid")) return call("subject_list", {});
    throw Error("Unavailable");
  });
  const historical = subject();
  f.db.create(historical);
  f.db.entry(historical.id, "You", "Old conversation");
  f.stage.tick();
  assert.equal(f.requests.length, 0);
  for (const goal of ["Invalid", "Unavailable", "Busy"]) {
    const s = subject();
    s.naming = "ready";
    f.db.create(s);
    f.db.entry(s.id, "You", goal);
    f.stage.tick();
    await settle();
    if (goal === "Busy") {
      assert.equal(f.db.subject(s.id).naming, "running");
      f.restart();
      await settle();
    }
    assert.equal(f.db.subject(s.id).naming, "failed");
    assert.equal(f.db.subject(s.id).title, s.title);
    f.stage.tick();
  }
  assert.equal(f.requests.length, 3);
  assert(f.requests.at(-1)!.signal.aborted);
  const empty = subject();
  f.db.create({ ...empty, naming: "ready" });
  f.stage.tick();
  await settle();
  assert.equal(f.db.subject(empty.id).naming, "failed");
  f.cfg.models!.fast!.contextWindow = 100;
  f.db.put("subjects", { ...historical, naming: "ready" });
  f.stage.tick();
  await settle();
  assert.equal(f.db.subject(historical.id).naming, "failed");
  assert.equal(f.requests.length, 3);
  for (const bad of [
    "",
    " title",
    "a".repeat(81),
    "two\nlines",
    "token=sample",
    "a\u202Eb",
  ])
    assert(!validTitle(bad));
});
