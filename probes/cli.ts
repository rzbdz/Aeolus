// Run the native CLI in a temporary home with a loopback model endpoint.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { parse } from "yaml";

const home = mkdtempSync(join(tmpdir(), "aeolus-probe-"));
const projectRule = "project-rule-" + crypto.randomUUID();
const files = ["CLAUDE.md", "AGENTS.md"].map((name) => join(home, name));
for (const file of files) writeFileSync(file, projectRule);
const session = crypto.randomUUID();
const assignments = parse(
  "assignments:\n  code: {scope: Modify source files, executor: worker-a}",
).assignments;
const assignment = assignments.code;
const fixed = `Understand the request, break it into tasks, and verify the results.
You may make very small changes yourself. For example, fix a typo directly if the impact is clear and easy to verify.
A small diff can have a large impact. Take particular care with permissions, data migrations, and public interfaces.
Use the assignments below for other work. You may handle unassigned work directly. Honor explicit delegation requests even for minor changes.
Include the goal, constraints, and acceptance checks. Review existing results and finish only outstanding work. Report any required executor that is unavailable.`;
const generated = "- code · " + assignment.scope + " → " + assignment.executor;
const requests: any[] = [];
let append: () => void;
let release: (() => void) | undefined;

function reply(res: ServerResponse, model: string, index: number) {
  const tool = index === 3;
  const usage = { input_tokens: 8, output_tokens: 3 };
  const message = {
    id: "msg_" + index,
    type: "message",
    role: "assistant",
    model,
    content: [],
    stop_reason: null,
    usage,
  };
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of [
    { type: "message_start", message },
    {
      type: "content_block_start",
      index: 0,
      content_block: tool
        ? { type: "tool_use", name: "Read", id: "toolu_01", input: {} }
        : { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: tool
        ? {
            type: "input_json_delta",
            partial_json: JSON.stringify({ file_path: files[0] }),
          }
        : {
            type: "text_delta",
            text: "response-" + index,
          },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: tool ? "tool_use" : "end_turn" },
      usage,
    },
    { type: "message_stop" },
  ])
    res.write(
      "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n",
    );
  res.end();
}

const server = createServer(async (req, res) => {
  if (req.url?.split("?")[0] !== "/v1/messages")
    return void res.writeHead(404).end();
  let raw = "";
  for await (const b of req) raw += b;
  const body = JSON.parse(raw);
  if (!body.stream) return void res.writeHead(400).end();
  const index = requests.push(body);
  if (index === 1 || index === 3) {
    // Hold A's response until each follow-up has its own *native* queued receipt.
    release = () => reply(res, body.model, index);
    append();
  } else reply(res, body.model, index);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const addr = server.address();
assert(addr && typeof addr !== "string");
const url = "http://127.0.0.1:" + addr.port;

async function attempt(resume: boolean) {
  const child = spawn(
    "claude",
    [
      "-p",
      "--verbose",
      "--permission-mode",
      "bypassPermissions",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--replay-user-messages",
      resume ? "--resume" : "--session-id",
      session,
      "--append-system-prompt",
      fixed + "\n" + generated,
    ],
    {
      env: {
        HOME: home,
        PATH: process.env.PATH,
        CLAUDE_CONFIG_DIR: home,
        ANTHROPIC_BASE_URL: url,
        ANTHROPIC_API_KEY: "probe",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      },
      cwd: home,
      timeout: 20000,
      killSignal: "SIGKILL",
    },
  );
  const closed = once(child, "close");
  child.stderr.pipe(process.stderr);
  child.stdin.on("error", () => {});
  const messages = resume
    ? ["probe-D", "probe-E"]
    : ["probe-A", "probe-B", "probe-C"];
  const ids = messages.map(() => crypto.randomUUID());
  function send(index: number) {
    child.stdin.write(
      JSON.stringify({
        type: "user",
        uuid: ids[index],
        session_id: session,
        message: { role: "user", content: messages[index] },
      }) + "\n",
    );
  }
  append = () =>
    messages.forEach((_, i) => {
      if (i) send(i);
    });
  send(0);
  const events: any[] = [];
  const queued = new Set<string>();
  const completed = new Set<string>();
  const results: any[] = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    const e = JSON.parse(line);
    events.push(e);
    if (e.type === "command_lifecycle") {
      if (e.state === "queued") queued.add(e.command_uuid);
      if (e.state === "completed") completed.add(e.command_uuid);
      if (release && ids.every((id) => queued.has(id))) {
        release();
        release = undefined;
      }
    }
    if (e.type === "result") results.push(e);
    if (
      !child.stdin.writableEnded &&
      ids.every((id) => completed.has(id)) &&
      ids.every((id) => results.some((r) => r.user_message_uuids?.includes(id)))
    )
      child.stdin.end();
  });
  const [code] = await closed;
  assert.equal(code, 0);
  for (const e of events) {
    if (e.session_id) assert.equal(e.session_id, session);
    if (e.subtype === "init") {
      assert.equal(e.permissionMode, "bypassPermissions");
      for (const tool of ["Edit", "Bash", "Read"])
        assert(e.tools.includes(tool));
    }
  }
  assert(events.some((e) => e.subtype === "init"));
  assert(
    results.every((e) => e.usage.input_tokens > 0 && e.usage.output_tokens > 0),
  );
  for (const id of ids)
    assert.deepEqual(
      events.filter((e) => e.command_uuid === id).map((e) => e.state),
      ["queued", "started", "completed"],
    );
  if (!resume) {
    assert.deepEqual(
      results.map((e) => e.result),
      ["response-1", "response-2"],
    );
    assert.deepEqual(results[1].user_message_uuids, ids.slice(1));
    assert(
      events.indexOf(results[0]) <
        events.findIndex(
          (e) => e.command_uuid === ids[1] && e.state === "started",
        ),
    );
    assert.equal(assignment.executor, "worker-a");
    assert(generated.endsWith("→ " + assignment.executor));
  } else {
    assert.deepEqual(
      results.map((e) => e.result),
      ["response-4"],
    );
    assert.deepEqual(results[0].user_message_uuids, ids);
    assert(
      events.some(
        (e) =>
          e.type === "user" &&
          e.tool_use_result?.file?.content === projectRule &&
          e.message.content.some(
            (p: any) =>
              p.type === "tool_result" && p.tool_use_id === "toolu_01",
          ),
      ),
    );
    assert(
      events.some(
        (e) =>
          e.type === "assistant" &&
          e.message.content.some(
            (p: any) => p.type === "tool_use" && p.id === "toolu_01",
          ),
      ),
    );
  }
}

try {
  await attempt(false);
  await attempt(true);
  assert.equal(requests.length, 4);
  for (const req of requests) {
    for (const marker of [...fixed.split("\n"), generated])
      assert.equal(JSON.stringify(req.system).split(marker).length, 2);
  }
  const history = JSON.stringify(requests.at(-1).messages);
  for (const text of [
    "probe-A",
    "probe-B",
    "probe-C",
    "response-2",
    "probe-D",
    "probe-E",
  ])
    assert(history.includes(text), text);
  assert(
    JSON.stringify(requests[0].messages).includes(projectRule),
    "native project rule",
  );
  for (const file of files)
    assert.equal(readFileSync(file, "utf8"), projectRule);
  console.log(
    "PASS: loopback Claude full access, project rules, resume, instructions, queued follow-ups across responses and Read, merged results",
  );
} finally {
  server.close();
  server.closeAllConnections();
  rmSync(home, { recursive: true, force: true });
}
