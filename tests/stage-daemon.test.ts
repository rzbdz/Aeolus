import { calls, setup } from "./fixture.ts";
import { test, after, type TestContext } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import type { Exchange, Subject, Run } from "../src/core/db.ts";
import type { ModelConfig } from "../src/core/models.ts";

const root = mkdtempSync(join(tmpdir(), "aeolus-stage-"));
const project = join(root, "project");
process.env.AEOLUS_HOME = join(root, "private");
process.env.AEOLUS_CONFIG = join(root, "config", "config.json");
mkdirSync(project);
after(() => rmSync(root, { recursive: true, force: true }));
const { Store } = await import("../src/core/db.ts");
const { loadModels } = await import("../src/core/models.ts");
const { MainStage } = await import("../src/mainstage/queue.ts");
const { compile } = await import("../src/mainstage/compiler.ts");
const { id } = await import("../src/core/config.ts");

type Tool = { name: string; args: unknown };
const create = (exchangeId: string, title = "test task", cwd?: string) => ({
  name: "dispatch_to_subject",
  args: { exchangeId, newTopic: { title, cwd } },
});
async function until(check: () => boolean) {
  for (let n = 0; n < 500; n++) {
    if (check()) return;
    await delay(10);
  }
  assert.fail("timed out: " + check);
}
async function fixture(
  t: TestContext,
  reply: (text: string, exchangeId: string) => Promise<string | Tool | Tool[]>,
  options: Partial<ModelConfig> = {},
) {
  mkdirSync(process.env.AEOLUS_HOME!);
  const requests: any[] = [];
  const http = createServer(async (req, res) => {
    let raw = "";
    for await (const s of req) raw += s;
    const b = JSON.parse(raw);
    requests.push(b);
    const exchangeId = /exchangeId=([\w-]+)/.exec(b.messages[0].content)?.[1];
    const result = exchangeId
      ? await reply(b.messages.at(-1).content[0].text, exchangeId)
      : "shared-summary";
    const delta =
      typeof result === "string"
        ? { content: result }
        : {
            tool_calls: [result].flat().map(({ name, args }, index) => ({
              index,
              id: "call" + index,
              type: "function",
              function: { name, arguments: JSON.stringify(args) },
            })),
          };
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const [d, reason] of [
      [{ role: "assistant", ...delta }, null],
      [{}, typeof result === "string" ? "stop" : "tool_calls"],
    ]) {
      res.write(
        "data: " +
          JSON.stringify({
            id: "m",
            object: "chat.completion.chunk",
            created: 1,
            model: b.model,
            choices: [{ index: 0, delta: d, finish_reason: reason }],
          }) +
          "\n\n",
      );
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const addr = http.address();
  assert(addr && typeof addr !== "string");
  const endpoint = {
    model: "fast",
    baseUrl: "http://127.0.0.1:" + addr.port + "/v1",
    ...options,
  };
  const cfg = {
    dir: root,
    architect: { adapter: "test" },
    executors: {},
    models: loadModels(root, {
      fast: endpoint,
      reasoning: { ...endpoint, model: "forbidden" },
    }),
  };
  let db = new Store();
  t.after(() => {
    http.closeAllConnections();
    http.close();
    db.db.close();
    rmSync(process.env.AEOLUS_HOME!, { recursive: true, force: true });
  });
  const actions: { path: string; body: any }[] = [];
  const make = () =>
    new MainStage(db, cfg, (path, b: any) => {
      actions.push({ path, body: b });
      if (path.startsWith("/v1/runs/")) {
        const r = db.run(path.split("/")[3]);
        if (path.endsWith("/answer")) {
          assert.equal(r.questionId, b.questionId);
          assert.equal(r.status, "waiting");
          r.status = "queued";
          r.answer = b.text;
          delete r.question;
        } else r.cancel = true;
        db.put("runs", r);
        return { runId: r.id };
      }
      const s: Subject =
        path === "/v1/subjects"
          ? {
              id: id(),
              title: b.title,
              adapter: "test",
              key: b.cwd,
              cwd: b.cwd,
              session: id(),
              resume: false,
              turns: 0,
            }
          : db.subject(path.split("/")[3]);
      if (path === "/v1/subjects") db.create(s);
      return db.enqueue(s, b.text);
    });
  let stage = make();
  function restart() {
    db.db.exec("DELETE FROM owner");
    db.db.close();
    db = new Store();
    stage = make();
  }
  function send(text: string, key: string = id()) {
    return (
      db.once(key, text, () => stage.accept(text)) as { exchangeId: string }
    ).exchangeId;
  }
  function get(key: string) {
    return db.get<Exchange>("exchanges", key);
  }
  async function done(key: string) {
    await until(() => get(key).status === "done");
    return get(key);
  }
  async function ask(text: string) {
    const key = send(text);
    stage.tick();
    return done(key);
  }
  return {
    get db() {
      return db;
    },
    get stage() {
      return stage;
    },
    send,
    get,
    done,
    ask,
    requests,
    actions,
    restart,
  };
}

for (const a of [false, true])
  for (const b of [false, true])
    test(`parallel Pi branches merge in input order, A dispatch=${a}, B dispatch=${b}`, async (t) => {
      const slow = Promise.withResolvers<void>();
      const f = await fixture(t, async (text, key) => {
        if (text.startsWith("alpha")) {
          await slow.promise;
          return a ? create(key, "first job") : "reply-alpha";
        }
        if (text.startsWith("bravo"))
          return b ? create(key, "second job") : "reply-bravo";
        return "ok";
      });
      const first = "alpha " + project,
        second = "bravo " + project;
      const ka = f.send(first, "same");
      assert.equal(f.send(first, "same"), ka);
      assert.throws(() => f.send(second, "same"));
      const kb = f.send(second);
      f.stage.tick();
      const xb = await f.done(kb);
      assert.equal(xb.kind, b ? "dispatch" : "direct", xb.answer);
      assert.equal(f.get(ka).status, "running");
      const prompt = JSON.stringify(
        f.requests.find((r) => r.messages.at(-1).content[0].text === second)
          .messages,
      );
      assert(prompt.includes(first));
      assert.equal(prompt.split(second).length, 2);
      slow.resolve();
      const xa = await f.done(ka);
      assert.equal(xa.kind, a ? "dispatch" : "direct", xa.answer);
      assert(xa.seq < xb.seq);
      for (const x of [xa, xb])
        if (x.run) f.db.entry("main", "result", "event-" + x.run, x.run);
      f.restart();
      await f.ask("summary?");
      const history = JSON.stringify(f.requests.at(-1).messages);
      for (const x of [xa, xb]) {
        for (const s of [x.text, x.run ? "event-" + x.run : x.answer!])
          assert.equal(history.split(s).length, 2, history);
        if (x.subject) assert(history.includes(x.subject));
      }
      assert.equal(f.requests.length, 3);
      assert(f.requests.every((r) => r.model === "fast"));
      assert(!history.includes(process.env.AEOLUS_HOME!));
      assert.equal(f.actions.length, Number(a) + Number(b));
      if (a && b) assert.equal((await f.ask("continue")).subject, xb.subject);
    });
