import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { consoleFixture, call, project } from "./console-fixture.ts";
import { setup, calls } from "./fixture.ts";
import { router } from "./router-fixture.ts";
import type { NativeSession } from "../src/contracts/session.ts";
import { history } from "../src/modules/sessions/work.ts";
const { Architects } = await import("../src/modules/architects/index.ts");
const { select, rotate } = await import("../src/modules/sessions/index.ts");
const { discover, attach } =
  await import("../src/modules/sessions/external.ts");

function synthetic(t: TestContext) {
  const cfg = { architect: { adapter: "claude", enabled: ["claude"] } };
  const catalog = new Architects();
  const client = catalog.get("claude").sessions!;
  const all: NativeSession[] = [1, 2].map((n) => ({
    id: crypto.randomUUID(),
    title: "Task " + n,
    updatedAt: n,
    revision: "snapshot",
    messages: [
      { role: "user", text: "Original goal " + n },
      { role: "assistant", text: "Previous result " + n },
    ],
  }));
  const lookups = t.mock.method(
    client,
    "find",
    async (_scope: unknown, session?: string) =>
      all.filter((i) => !session || i.id === session),
  );
  const f = consoleFixture(
    t,
    (req, exchangeId) => {
      if (req.kind === "title") return { text: "Original task" };
      if (req.text === "Continue") {
        const { focus } = JSON.parse(req.history.split("\n").at(-1)!);
        return call("dispatch_to_subject", { exchangeId, subjectId: focus });
      }
      if (req.text === "General help") return { text: "General answer." };
      const adapter = req.text.includes("Codex") ? "codex" : "claude";
      return call("find_sessions", { exchangeId, adapter, cwd: project });
    },
    cfg,
  );
  const find = () => f.ask("Find Claude history in " + project);
  return { f, all, lookups, find, catalog };
}
test("an omitted adapter cannot broaden a scoped native lookup", async (t) => {
  const f = consoleFixture(t, (_, exchangeId) =>
    call("find_sessions", { exchangeId, cwd: project }),
  );
  const catalog = new Architects();
  const calls = catalog
    .ids()
    .map((id) =>
      t.mock.method(catalog.get(id).sessions!, "find", async () => []),
    );
  await f.ask("Find my Claude session in " + project);
  assert.deepEqual(
    calls.map((c) => c.mock.callCount()),
    [1, 0],
  );
  await f.ask("Find sessions in " + project);
  assert.deepEqual(
    calls.map((c) => c.mock.callCount()),
    [2, 1],
  );
});

test("an on-demand search keeps candidates private until selection and explicit confirmation", async (t) => {
  const { f, find, all, lookups } = synthetic(t);
  await f.ask("General help");
  f.db.snapshot();
  f.stage.tick();
  f.restart();
  assert.equal(lookups.mock.callCount(), 0);
  assert.equal((await f.ask("Find Claude history")).kind, "failed");
  assert.equal((await f.ask("Find in " + project)).kind, "failed");
  assert.equal(
    (await f.ask("Find Codex history in " + project)).kind,
    "failed",
  );
  assert.equal(lookups.mock.callCount(), 0);
  const q = await find();
  assert.equal(q.kind, "choose");
  const snap = f.db.snapshot();
  assert.deepEqual(snap.subjects, []);
  assert(!JSON.stringify(snap).includes("Previous result"));
  const item = snap.inbox.at(-1)!;
  assert.equal(item.form!.choices.length, 2);
  assert.match(item.form!.choices[0], /Task 2/);
  assert.throws(() => f.answer(item, { decision: "approve" }), /Select/);
  const { exchangeId } = f.answer(item, { choices: [1] });
  const approval = f.db.snapshot().inbox.at(-1)!;
  assert.equal(approval.kind, "confirmation");
  assert.equal(approval.source, exchangeId);
  assert.match(approval.text, new RegExp(all[0].id));
  assert.equal(f.db.snapshot().subjects.length, 0);
  assert.equal(lookups.mock.callCount(), 1);
  f.restart();
  const accepted = f.answer(approval, { decision: "approve" });
  assert.throws(() => f.answer(approval, { decision: "approve" }), /unknown/);
  assert(!JSON.stringify(f.db.snapshot().exchanges).includes("revision"));
  const result = await f.done(accepted.exchangeId!);
  assert.equal(result.kind, "managed", result.answer);
  assert.equal(lookups.mock.callCount(), 2);
  assert.equal(f.db.active().length, 0);
  const s = f.db.subject(result.subject!);
  assert.equal(s.session, all[0].id);
  assert.equal(s.firstResume, true);
  assert.equal(s.resume, true);
  assert.equal(s.through, 2);
  assert.deepEqual(
    history(f.db, s.id).map((i) => i.text),
    ["Original goal 1", "Previous result 1"],
  );
  assert(!JSON.stringify(f.db.snapshot()).includes(all[1].id));
  const follow = await f.ask("Continue");
  assert.equal(follow.subject, s.id);
  assert.equal(f.db.run(follow.run!).text, "Continue");
  assert(!f.requests.at(-1)!.history.includes("Previous result"));
  assert(!f.requests.at(-1)!.history.includes(all[0].id));
  assert.equal(lookups.mock.callCount(), 2);
});

test("a busy session is reviewable and can be adopted only after it closes", async (t) => {
  const { f, all, find, lookups } = synthetic(t);
  all.pop();
  const target = all[0];
  target.activity = { status: "busy", terminal: "sample:3.1" };
  const preview = await find();
  assert.equal(preview.kind, "confirm");
  assert.match(preview.answer!, /Status\s+Busy/);
  assert.match(preview.answer!, /Terminal\s+sample:3\.1/);
  assert.match(preview.answer!, /Close .* before confirming/);
  assert(preview.answer!.includes(target.id));
  assert.equal(f.db.snapshot().subjects.length, 0);
  assert.equal(f.db.snapshot().runs.length, 0);
  assert.equal(lookups.mock.callCount(), 1);
  const item = f.db.snapshot().inbox[0];
  await f.ask("General help");
  assert(!f.requests.at(-1)!.history.includes("sample:3.1"));
  assert(!f.requests.at(-1)!.history.includes(target.id));
  f.restart();
  assert.equal(lookups.mock.callCount(), 1);
  delete target.activity;
  const result = await f.done(
    f.answer(item, { decision: "approve" }).exchangeId!,
  );
  assert.equal(result.kind, "managed", result.answer);
  assert.equal(f.db.subject(result.subject!).session, target.id);
  assert.equal(lookups.mock.callCount(), 2);
  assert.equal(f.db.snapshot().runs.length, 0);
});

test("a client that appends on exit requires fresh approval for that ID without another model call", async (t) => {
  const { f, all, find, lookups } = synthetic(t);
  all.pop();
  const target = all[0];
  target.activity = { status: "open", terminal: "sample:3.1" };
  await find();
  const first = f.db.snapshot().inbox[0];
  delete target.activity;
  target.revision = "after exit";
  target.updatedAt = 300000;
  target.title = "Updated title";
  const stale = await f.done(
    f.answer(first, { decision: "approve" }).exchangeId!,
  );
  assert.equal(stale.kind, "confirm", stale.answer);
  const renewed = f.db.snapshot().inbox[0];
  assert.notEqual(renewed.id, first.id);
  assert(renewed.text.includes(target.id));
  assert.match(renewed.text, /Session changed/);
  assert.match(renewed.text, /Updated title/);
  assert(!renewed.text.includes("sample:3.1"));
  assert.equal(f.db.snapshot().subjects.length, 0);
  assert(!JSON.stringify(f.db.snapshot()).includes("Previous result"));
  assert.throws(() => f.answer(first, { decision: "approve" }), /unknown/);
  f.restart();
  const adopted = await f.done(
    f.answer(renewed, { decision: "approve" }).exchangeId!,
  );
  assert.equal(adopted.kind, "managed");
  assert.equal(f.db.subject(adopted.subject!).session, target.id);
  assert.equal(f.requests.length, 1);
  assert.deepEqual(
    lookups.mock.calls.map((c) => c.arguments[1]),
    [undefined, target.id, target.id],
  );
});

test("refresh cannot substitute another session or expose incomplete evidence", async (t) => {
  const { f, all, find, lookups } = synthetic(t);
  const other = all.pop()!;
  const session = { ...all[0], revision: "new" };
  all[0].activity = { status: "open" };
  for (const response of [
    [],
    [other],
    [session, other],
    [{ ...session, revision: "" }],
    [{ ...session, messages: [] }],
  ]) {
    await find();
    const approval = f.db.snapshot().inbox.at(-1)!;
    lookups.mock.mockImplementationOnce(async () => response);
    const result = await f.done(
      f.answer(approval, { decision: "approve" }).exchangeId!,
    );
    assert.equal(result.kind, "failed", result.answer);
    assert(!f.db.snapshot().inbox.some((i) => i.kind === "confirmation"));
    assert.equal(f.db.snapshot().subjects.length, 0);
  }
  assert(!JSON.stringify(f.db.snapshot()).includes(other.id));
});

test("a mixed list labels the open client and rechecks it after selection", async (t) => {
  const { f, all, find } = synthetic(t);
  all[1].activity = { status: "open" };
  const preview = await find();
  assert.equal(preview.kind, "choose");
  const item = f.db.snapshot().inbox[0];
  const [open, closed] = item.form!.choices;
  assert.match(open, /Open/);
  assert(!closed.includes("Open"));
  f.answer(item, { choices: [0] });
  const approval = f.db.snapshot().inbox[0];
  assert.match(approval.text, /Status\s+Open/);
  assert(!approval.text.includes("Terminal"));
  const blocked = await f.done(
    f.answer(approval, { decision: "approve" }).exchangeId!,
  );
  assert.equal(blocked.kind, "failed");
  assert.match(blocked.answer!, /open/);
  assert.equal(f.db.snapshot().subjects.length, 0);
  assert.equal(f.db.snapshot().runs.length, 0);
  assert(!JSON.stringify(f.db.snapshot()).includes("Previous result"));
});

test("a new writer blocks an earlier preview and an empty result gives no activity advice", async (t) => {
  const { f, all, find } = synthetic(t);
  all.pop();
  await find();
  const approval = f.db.snapshot().inbox[0];
  all[0].activity = { status: "busy" };
  const result = await f.done(
    f.answer(approval, { decision: "approve" }).exchangeId!,
  );
  assert.equal(result.kind, "failed");
  assert.equal(f.db.snapshot().subjects.length, 0);
  all.pop();
  assert.equal((await find()).answer, "No eligible external sessions found.");
});

test("a stale revision, a competing claim and a parked session cannot be adopted", async (t) => {
  const { f, find, all, lookups } = synthetic(t);
  all.pop();
  const propose = async () => {
    assert.equal((await find()).kind, "confirm");
    return f.db.snapshot().inbox.at(-1)!;
  };
  f.answer(await propose(), { decision: "decline" });
  assert.equal(lookups.mock.callCount(), 1);
  const stale = await propose();
  all[0].revision = "changed";
  const approve = (i: typeof stale) =>
    f.done(f.answer(i, { decision: "approve" }).exchangeId!);
  assert.match((await approve(stale)).answer!, /changed/);
  assert.equal(f.db.snapshot().subjects.length, 0);
  const first = await propose();
  const second = await propose();
  const results = await Promise.all([approve(first), approve(second)]);
  assert.deepEqual(results.map((r) => r.kind).sort(), ["failed", "managed"]);
  const s = f.db.snapshot().subjects[0];
  assert.equal(f.db.snapshot().subjects.length, 1);
  assert.match((await find()).answer!, /No eligible/);
  select(f.db, s, "codex", null);
  assert.match((await find()).answer!, /No eligible/);
  select(f.db, s, "claude", null);
  assert(s.firstResume);
  rotate(f.db, s);
  assert.equal(s.firstResume, undefined);
  assert.match((await find()).answer!, /No eligible/);
});
test("project, client profile, cancellation and adapter failures are checked again at commit", async (t) => {
  const { f, all, find, catalog } = synthetic(t);
  all.pop();
  await find();
  const item = f.db.snapshot().inbox[0];
  const access = catalog.get("claude").sessions!;
  const candidate = {
    ...all[0],
    cwd: project,
    key: project,
    profile: access.profile(),
    adapter: "claude",
  };
  const messages = all[0].messages!;
  assert.throws(
    () =>
      attach(f.db, f.cfg, {
        candidate: { ...candidate, key: "/other" },
        messages,
      }),
    /Project changed/,
  );
  t.mock.method(access, "profile", () => "other");
  assert.match(
    (await f.done(f.answer(item, { decision: "approve" }).exchangeId!)).answer!,
    /profile/,
  );
  const s = attach(f.db, f.cfg, {
    candidate: { ...candidate, title: "", adapter: "codex" },
    messages,
  });
  assert.equal(s.title, "codex session");
  f.db.enqueue(s, "work");
  assert.throws(() => attach(f.db, f.cfg, { candidate, messages }), /in use/);
  t.mock.method(access, "find", async () => {
    throw Error("not available");
  });
  assert.match((await find()).answer!, /Unavailable: claude/);
  const signal = AbortSignal.abort();
  await assert.rejects(
    discover(f.db, f.cfg, catalog, signal, { cwd: project }),
  );
});
for (const missing of [false, true])
  test(
    "the daemon resumes only the confirmed native identity" +
      (missing ? " and never retries a missing session" : ""),
    async (t) => {
      const fast = await router();
      t.after(fast.close);
      const { dir, cwd, api, until, restart, close } = await setup(
        {
          models: fast.models,
          architect: { adapter: "claude", enabled: ["claude"] },
        },
        { PATH: process.env.PATH },
      );
      t.after(close);
      const sessionId = crypto.randomUUID();
      const directory =
        dir + "/.claude/projects/" + cwd.replace(/[^a-zA-Z0-9]/g, "-");
      mkdirSync(directory, { recursive: true });
      const lines = ["user", "assistant"].map((role, i) =>
        JSON.stringify({
          type: role,
          sessionId,
          cwd,
          message: { role, content: i ? "Prior answer" : "Earlier task" },
        }),
      );
      writeFileSync(directory + "/" + sessionId + ".jsonl", lines.join("\n"));
      await api();
      await restart();
      assert(!existsSync(dir + "/lookups"));
      await api("mainstage/send", { text: "Find a Claude session in " + cwd });
      const q = (await until((s) => s.inbox.length)).inbox[0];
      assert.equal(q.kind, "confirmation", q.text);
      await api("inbox/" + q.id + "/answer", {
        questionId: q.questionId,
        decision: "approve",
      });
      const before = await until((s) => s.subjects.length);
      assert.equal(before.runs.length, 0);
      assert.equal(before.subjects[0].session, sessionId);
      assert(!existsSync(cwd + "/calls"));
      assert.equal(
        readFileSync(dir + "/lookups", "utf8")
          .trim()
          .split("\n").length,
        2,
      );
      if (missing) writeFileSync(cwd + "/missing-session", "");
      await restart();
      await api("subjects/" + before.subjects[0].id + "/send", {
        text: "Continue",
      });
      const final = await until((s) =>
        ["completed", "failed"].includes(s.runs[0].status),
      );
      assert.equal(final.subjects[0].session, sessionId);
      assert.equal(final.runs.length, 1);
      if (missing) {
        assert.equal(final.runs[0].status, "failed");
        assert.equal(readFileSync(cwd + "/missing-session", "utf8"), sessionId);
        assert(!existsSync(cwd + "/calls"));
        assert.equal(final.subjects[0].firstResume, true);
      } else {
        const [c] = calls(cwd);
        assert.equal(final.runs[0].status, "completed");
        assert(c.args.includes("--resume"));
        assert.equal(c.session_id, sessionId);
        assert.equal(c.input, "Continue");
        assert.equal(final.subjects[0].firstResume, undefined);
      }
    },
  );

test("the first native resume refuses a changed profile or incompatible instructions before launching a worker", async (t) => {
  const { f, find, all } = synthetic(t);
  all.pop();
  await find();
  const item = f.db.snapshot().inbox[0];
  const adopted = await f.done(
    f.answer(item, { decision: "approve" }).exchangeId!,
  );
  const s = f.db.subject(adopted.subject!);
  const path = process.env.PATH;
  process.env.PATH = project;
  try {
    for (const [changed, reason] of [
      [{ profile: "replaced" }, /profile/],
      [{ sessionKey: "old" }, /instructions/],
    ] as const) {
      f.db.put("subjects", { ...s, ...changed });
      const { runId } = f.db.enqueue(s, "Follow-up");
      f.dispatcher.tick();
      const run = f.db.run(runId);
      assert.equal(run.status, "failed");
      assert.match(run.result!, reason);
      assert.equal(run.attempt, undefined);
      assert.equal(f.db.subject(s.id).session, s.session);
    }
  } finally {
    process.env.PATH = path;
  }
});

test("an adopted request without a report defers automatic naming", async (t) => {
  const { f, find, all } = synthetic(t);
  all.pop();
  all[0].messages!.pop();
  await find();
  const item = f.db.snapshot().inbox[0];
  const adopted = await f.done(
    f.answer(item, { decision: "approve" }).exchangeId!,
  );
  assert.equal(f.db.subject(adopted.subject!).naming, "awaiting");
  f.stage.tick();
  assert.equal(f.requests.filter((r) => r.kind === "title").length, 0);
});
