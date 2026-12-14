import { createInterface } from "node:readline";
import { architect, type Outcome } from "../src/modules/architects/index.ts";
// Exercise the installed CLI without loading user credentials or contacting a model.
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const home = mkdtempSync(join(tmpdir(), "aeolus-codex-"));
const requests: string[] = [];
let steer: () => void;
const server = createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/v1/responses") {
    res.writeHead(404).end();
    return;
  }
  let raw = "";
  for await (const chunk of req) raw += chunk;
  requests.push(raw);
  if (requests.length === 1) {
    steer();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const message = {
    type: "message",
    role: "assistant",
    id: "msg_1",
    status: "completed",
    content: [{ type: "output_text", text: "local response", annotations: [] }],
  };
  const response = {
    id: "resp_1",
    object: "response",
    status: "completed",
    output: [message],
    usage: { input_tokens: 15, output_tokens: 4, total_tokens: 19 },
  };
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "x-codex-primary-used-percent": "37",
    "x-codex-primary-window-minutes": "300",
    "x-codex-primary-reset-at": "2000000000",
  });
  for (const event of [
    {
      type: "response.created",
      response: { ...response, status: "in_progress", output: [] },
    },
    { type: "response.output_item.done", output_index: 0, item: message },
    { type: "response.completed", response },
  ])
    res.write("data: " + JSON.stringify(event) + "\n\n");
  res.end();
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  writeFileSync(
    join(home, "config.toml"),
    `model_provider="local_test"
model="gpt-5.4"
[model_providers.local_test]
name="Local test"
base_url="http://127.0.0.1:${address.port}/v1"
wire_api="responses"
requires_openai_auth=false
supports_websockets=false
`,
  );
  let session = "";
  let previousUsage: Outcome["totals"];
  for (const prompt of ["initial prompt", "follow up", "new policy"]) {
    const changed = prompt === "new policy";
    if (changed) {
      session = "";
      previousUsage = undefined;
    }
    const rule = changed ? "updated rule" : "local rule";
    const initial = crypto.randomUUID();
    const invocation = architect({
      adapter: "codex",
      session,
      resume: !!session,
      prompt,
      commandId: initial,
      timeoutMs: 20000,
      instructions: rule,
      previousUsage,
    });
    const child = spawn(invocation.bin, invocation.args, {
      cwd: home,
      timeout: 7000,
      env: { HOME: home, PATH: process.env.PATH, CODEX_HOME: home },
    });
    let err = "";
    const receipts = new Map();
    const consumed = new Set<string>();
    const follow = crypto.randomUUID();
    let result: Outcome | undefined;
    let reported = false;
    const send = (data: string) => child.stdin.write(data);
    invocation.bind!(send, (event) => {
      if (event.type === "receipt") receipts.set(event.id, event.state);
    });
    steer = () => send(invocation.input(follow, "additional instruction"));
    child.stderr.on("data", (b) => (err += b));
    createInterface({ input: child.stdout }).on("line", (line) => {
      const { method, params } = JSON.parse(line);
      if (method === "item/completed" && params.item.type === "userMessage")
        consumed.add(params.item.clientId);
      const event = invocation.read(line);
      if (event?.type === "quota")
        reported = event.quota.windows[0]?.usedPercent === 37;
      if (event?.type === "reply") {
        result = event.outcome;
        child.stdin.end();
      }
    });
    send(invocation.input(initial, prompt));
    const [code] = await once(child, "close");
    assert.equal(code, 0, err);
    assert(result);
    assert(reported);
    assert(consumed.has(initial));
    if (prompt === "initial prompt") {
      assert(consumed.has(follow));
      assert.equal(receipts.get(follow), "completed");
    }
    assert.equal(result.result, "local response");
    assert(result.nativeSession);
    if (session) assert.equal(result.nativeSession, session);
    session = result.nativeSession;
    previousUsage = result.totals;
    assert.equal((result.usage as any).input_tokens, 15);
    assert(requests.at(-1)?.includes(rule));
    assert(requests.at(-1)?.includes(prompt));
  }
  assert.equal(requests.length, 4);
  assert(!requests[3].includes("local rule"));
  assert(requests[1].includes("additional instruction"));
  assert(requests[2].includes("initial prompt"));
  console.log(
    "Codex thread creation, live steer, instructions, usage and resume passed.",
  );
} finally {
  server.close();
  rmSync(home, { recursive: true, force: true });
}
