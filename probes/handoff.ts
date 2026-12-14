// Run both installed clients with private homes, scripted quota evidence
// and a loopback model. No account settings or live endpoints are needed.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { setup } from "../tests/fixture.ts";
import { reply } from "./replies.ts";

const requests: { adapter: string; at: number; body: any }[] = [];
const marker = "Preserve the original public interface.";
const followup = "Check the next change.";
const server = createServer(async (req, res) => {
  const path = req.url?.split("?")[0];
  const adapter =
    path === "/v1/messages"
      ? "claude"
      : path === "/v1/responses"
        ? "codex"
        : undefined;
  if (req.method !== "POST" || !adapter) return void res.writeHead(404).end();
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const index = requests.length;
  requests.push({ adapter, at: performance.now(), body });
  // Each client reads the original wording once over real MCP transport.
  const call =
    index === 2 || index === 4
      ? { name: "read_work", args: { position: 1 } }
      : undefined;
  reply(res, adapter, body, index, "Finding " + index, call);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const addr = server.address();
assert(addr && typeof addr !== "string");
const url = "http://127.0.0.1:" + addr.port;
const instance = await setup(
  {
    architect: {
      adapter: "claude",
      enabled: ["claude", "codex"],
      autoHandoff: true,
      priorities: { claude: "high", codex: "medium" },
    },
    modules: { mainstage: { enabled: false }, delegation: { enabled: false } },
    timeoutMs: 12000,
  },
  {
    LANG: "C.UTF-8",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    ANTHROPIC_API_KEY: "placeholder",
    ANTHROPIC_BASE_URL: url,
  },
);
const { dir, api, follow, until, restart, close } = instance;
const db = new DatabaseSync(dir + "/state/state.sqlite");
let subject: string | undefined;
const bindings = new Map<string, string>();
try {
  unlinkSync(dir + "/claude");
  mkdirSync(dir + "/.codex");
  writeFileSync(
    dir + "/.codex/config.toml",
    `model_provider="local_test"
model="gpt-5.4"
[model_providers.local_test]
name="Local test"
base_url="${url}/v1"
wire_api="responses"
requires_openai_auth=false
supports_websockets=false
`,
  );
  for (const adapter of ["claude", "claude", "codex", "claude", "codex"]) {
    // Replace samples only while the fixture has no active work. A fresh
    // daemon must restore the selected native binding from disk each time.
    const checkedAt = Date.now();
    for (const name of ["claude", "codex"]) {
      const blocked = name === "claude" && adapter === "codex";
      db.prepare("INSERT OR REPLACE INTO quota_state VALUES(?,?)").run(
        name,
        JSON.stringify({
          sample: {
            state: blocked ? "exhausted" : "available",
            checkedAt,
            windows: [],
          },
          retryAt: checkedAt + 60000,
          failures: 0,
          blockedAt: blocked ? checkedAt : undefined,
        }),
      );
    }
    await restart();
    const index = requests.length;
    const start = performance.now();
    const { subjectId, runId } = subject
      ? await api("subjects/" + subject + "/send", { text: followup })
      : await follow(marker);
    subject = subjectId;
    const state = await until((snapshot) =>
      snapshot.runs.some(
        (r: any) => r.id === runId && !["queued", "running"].includes(r.status),
      ),
    );
    const run = state.runs.find((r: any) => r.id === runId);
    assert.equal(run.status, "completed", run.result);
    const s = state.subjects[0];
    assert.equal(s.adapter, adapter);
    if (bindings.has(adapter)) assert.equal(s.session, bindings.get(adapter));
    else bindings.set(adapter, s.session);
    const row = db
      .prepare("SELECT body FROM attempts WHERE id=?")
      .get(run.attempt);
    const { packet } = JSON.parse(String(row?.body));
    assert.equal(packet.status, "confirmed");
    assert.equal(
      packet.mode,
      index < 2 ? "direct" : index === 2 ? "checkpoint" : "delta",
    );
    assert.equal(requests.length, index + (index === 2 || index === 4 ? 2 : 1));
    const { at, body, adapter: receiver } = requests[index];
    assert.equal(receiver, adapter);
    const messages = body.messages ?? body.input;
    const last = JSON.stringify(
      messages.findLast((m: any) => m.role === "user"),
    );
    assert(last.includes(index === 0 ? marker : followup));
    if (index >= 2) {
      const tools = JSON.stringify(body.tools);
      if (adapter === "codex") assert(tools.includes("read_work"));
      assert(!tools.includes("aeolus__delegate"));
    }
    if (index === 2 || index === 4) {
      const next = requests[index + 1].body;
      const result =
        adapter === "codex"
          ? next.input.findLast((e: any) => e.type === "function_call_output")
          : next.messages
              .flatMap((m: any) => m.content)
              .findLast((e: any) => e.type === "tool_result");
      assert(
        JSON.stringify(result)?.includes(marker),
        "MCP evidence unavailable",
      );
    }
    if (index >= 4) {
      assert(!last.includes(marker));
      assert(last.includes("Finding " + (index - 1)));
    }
    console.log(adapter, packet.mode, {
      firstRequestMs: Math.round(at - start),
      requests: requests.length - index,
      userFrameBytes: Buffer.byteLength(last),
      reportedUsage: run.usage ?? "unknown",
    });
  }
  assert.equal(bindings.size, 2);
  assert.equal(requests.length, 7);
  console.log(
    "PASS two native bindings, three transfers, two explicit evidence reads",
  );
} finally {
  db.close();
  await close();
  server.closeAllConnections();
  server.close();
}
