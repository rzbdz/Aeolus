import { test } from "node:test";
import assert from "node:assert/strict";
import { calls, setup } from "./fixture.ts";

test("native input keeps one run across restart and defers rotation until idle", async (t) => {
  const { api, until, restart, close, cwd } = await setup();
  t.after(close);
  const request = { requestId: "one", cwd, text: "slow" };
  const a = await api("subjects", request);
  assert.deepEqual(await api("subjects", request), a);
  await assert.rejects(
    api("subjects", { ...request, text: "duplicate" }),
    /conflict/,
  );
  const path = "subjects/" + a.subjectId;
  const before = await until((s) => s.runs[0].progress === "read");
  const b = await api(path + "/send", { text: "another" });
  assert.equal(b.runId, a.runId);
  await until((s) => s.inputs[0].status === "completed");
  await api(path + "/rotate", {});
  await restart();
  const done = await until(
    (s) =>
      s.runs[0].status === "completed" &&
      s.subjects[0].session !== before.subjects[0].session,
  );
  assert.equal(done.runs.length, 1);
  assert.deepEqual(
    done.entries.find((e: any) => e.text === "ok another").commandIds,
    [b.inputId],
  );
  assert.deepEqual(
    done.entries.find((e: any) => e.text === "ok slow").commandIds,
    [done.runs[0].attempt],
  );
  assert.equal(calls(cwd).length, 2);
  assert.equal(new Set(calls(cwd).map((c) => c.session_id)).size, 1);
  assert(done.entries.some((e: any) => e.text === "ok another"));
  await api(path + "/send", { text: "next" });
  await until((s) => s.runs[1].status === "completed");
  assert.match(calls(cwd)[2].input, /Handoff.*|previous/);
  assert(calls(cwd)[2].input.includes("another"));
  await api(path + "/rotate", {});
  await api(path + "/send", { text: "third" });
  await until((s) => s.runs[2].status === "completed");
  const seed = calls(cwd)[3].input;
  assert.match(seed, /"earlierReplies":.*"result":"ok another"/);
  assert.match(seed, /"requests":\["slow","another","next"\]/);
});
test("answers consume a single question, cancellation and manual rotation", async (t) => {
  const { api, until, close, cwd } = await setup();
  t.after(close);
  const a = await api("subjects", { cwd, text: "ask" });
  const v = await until((s) => s.runs[0].status === "waiting");
  const path = "subjects/" + a.subjectId,
    answer = "runs/" + a.runId + "/answer";
  const questionId = v.runs[0].questionId;
  const r = await api(path + "/send", { text: "more" });
  assert.equal(r.delivery, "rejected");
  await assert.rejects(api(answer, { text: "first", questionId: "stale" }));
  await api(answer, { text: "reject-answer", questionId });
  const again = await until((s) => s.runs[0].status === "waiting");
  assert.equal(again.runs[0].questionId, questionId);
  assert(
    again.events.some(
      (e: any) => e.topic === "run.answer_queued" && e.entity === a.runId,
    ),
  );
  assert.equal(again.runs[0].answer, undefined);
  assert(
    again.entries.some(
      (e: any) => e.role === "Not delivered" && e.text === "reject-answer",
    ),
  );
  await api(answer, { text: "ok", questionId });
  await assert.rejects(api(answer, { text: "twice", questionId }));
  await until((s) => s.runs[0].status === "completed");
  assert(calls(cwd)[1].args.includes("--resume"));
  await api(path + "/rotate", {});
  assert(!(await api()).subjects[0].seed.includes("reject-answer"));
  assert.notEqual((await api()).subjects[0].session, v.subjects[0].session);
  const c = await api("subjects", { cwd, text: "block" });
  await until((s) => s.runs[1].progress);
  const d = await api("subjects", { cwd, text: "queued behind workspace" });
  const blocked = await api();
  assert.deepEqual(blocked.runs[2].blockedBy, [c.runId]);
  assert(blocked.runs[1].activityAt >= blocked.runs[1].started);
  await api("runs/" + d.runId + "/cancel", {});
  await api("runs/" + c.runId + "/cancel", {});
  await until((s) =>
    s.runs.slice(1).every((r: any) => r.status === "cancelled"),
  );
});
test("reject missing targets, private directories and obsolete selectors", async (t) => {
  const { api, close, dir, cwd } = await setup();
  t.after(close);
  for (const body of [
    {},
    { cwd: "." },
    { cwd: dir + "/state" },
    { cwd: dir + "/config" },
    { cwd, architectId: "unknown" },
    { cwd, mode: "whatever" },
    { cwd, model: "abc" },
    { cwd, requestId: "ms:aaa" },
    { cwd, text: " " },
  ])
    await assert.rejects(api("subjects", { text: "no", ...body }));
  await assert.rejects(api("mainstage/send", { text: "hey" }));
  await assert.rejects(api("subjects/absent/send", { text: "nothing" }));
  await assert.rejects(api("runs/bad"));
  await assert.rejects(api("architects"));
  assert.equal((await api()).subjects.length, 0);
  assert.equal((await api("health")).ok, true);
});

test("SSE replays by cursor and reports native receipt states after a real send", async (t) => {
  const { request } = await import("node:http");
  const { api, until, dir, close, cwd } = await setup();
  t.after(close);
  const stream = (cursor?: number) =>
    new Promise<string>((resolve, reject) => {
      const q = request(
        {
          socketPath: dir + "/state/aeolusd.sock",
          path: "/v1/events/stream",
          headers:
            cursor === undefined ? {} : { "Last-Event-ID": String(cursor) },
        },
        (res) => {
          let raw = "";
          res.on("data", (chunk) => {
            raw += chunk;
            if (raw.includes("data: ") || res.statusCode === 400) {
              resolve(raw);
              res.destroy();
            }
          });
        },
      );
      q.on("error", reject);
      q.setTimeout(4000, () => q.destroy(Error("no event")));
      q.end();
    });
  assert.match(await stream(-1), /invalid cursor/);
  const first = await api("subjects", { cwd, text: "slow" });
  await until((s) => s.runs[0].progress === "read");
  assert.match(await stream(), /subject.created/);
  const message = { requestId: "append-once", text: "second" };
  const path = "subjects/" + first.subjectId + "/send";
  const r = await api(path, message);
  assert.deepEqual(await api(path, message), r);
  await until((s) => s.runs[0].status === "completed");
  assert.equal(calls(cwd).length, 2);
  assert.equal((await api("runs/" + first.runId)).result, "ok slow");
  await assert.rejects(api("subjects", { text: "x".repeat(129000), cwd }));
});

test("preflight failures keep the original pending question and never launch an oversized reply", async (t) => {
  const { api, until, cwd, close } = await setup({
    contextWindow: 400,
    models: {
      fast: {
        baseUrl: "http://localhost",
        model: "test",
        apiKeyEnv: "AEOLUS_TEST_SECRET",
      },
    },
  });
  t.after(close);
  await assert.rejects(
    api("subjects", { cwd, text: "a".repeat(129000) }),
    /too large/,
  );
  const a = await api("subjects", { cwd, text: "ask" });
  const q = (await until((s) => s.runs[0].status === "waiting")).runs[0]
    .questionId;
  await api("runs/" + a.runId + "/answer", {
    questionId: q,
    text: "✓".repeat(400),
  });
  const v = await until((s) => s.runs[0].status === "waiting");
  assert.equal(v.runs[0].questionId, q);
  assert(
    v.entries.some((e: any) =>
      e.text.includes("exceeds the architect context"),
    ),
  );
  assert.equal(calls(cwd).length, 1);
  assert.equal(calls(cwd)[0].secret, false);
  await api("runs/" + a.runId + "/answer", { questionId: q, text: "yes" });
  await until((s) => s.runs[0].status === "completed");
});

test("unknown commands and missing request targets fail before dispatch", async () => {
  const { api } = await import("../src/server/http.ts");
  const server = api({} as import("../src/control/dispatcher.ts").Dispatcher);
  for (const url of [undefined, "/v1/subjects/id/replace"]) {
    const response = Promise.withResolvers<number>();
    server.emit(
      "request",
      { method: "POST", url },
      {
        writeHead: (status: number) => response.resolve(status),
        end: () => {},
      },
    );
    assert.equal(await response.promise, 404);
  }
});

test("Codex steers the active turn across daemon restart without launching a second writer", async (t) => {
  const { dir, cwd, api, until, close, restart } = await setup({
    architect: { adapter: "codex" },
  });
  t.after(close);
  const { writeFileSync, readFileSync } = await import("node:fs");
  writeFileSync(
    dir + "/codex",
    "#!/usr/bin/env node\n" + readFileSync("tests/fixtures/codex.cjs", "utf8"),
    { mode: 0o700 },
  );
  const run = await api("subjects", { cwd, text: "slow" });
  await until((s) => s.runs[0].progress === "commandExecution");
  await restart();
  const more = await api("subjects/" + run.subjectId + "/send", {
    text: "also check this",
  });
  assert.equal(more.runId, run.runId);
  const done = await until((s) => s.runs[0].status === "completed");
  assert.equal(done.inputs[0].status, "completed");
  assert(
    done.entries.some((entry: any) => entry.commandIds?.includes(more.inputId)),
  );
  assert.equal(
    readFileSync(cwd + "/codex-calls", "utf8")
      .trim()
      .split("\n").length,
    1,
  );
});
