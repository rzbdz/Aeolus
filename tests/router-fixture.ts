// Deterministic local Pi provider for daemon, CLI and terminal tests.
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
export async function router() {
  const requests: any[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const data = JSON.parse(raw);
    requests.push(data);
    const exchangeId = /exchangeId=([\w-]+)/.exec(
      data.messages[0].content,
    )?.[1];
    const text = data.messages.at(-1).content[0].text;
    const cwd = text.split('"')[1] ?? text.split(" ").at(-1);
    const management = {
      "Rename Inspect project to Compiler review": {
        operation: "rename",
        title: "Compiler review",
      },
      "Detach Compiler review": { operation: "detach" },
      "Restore Compiler review": { operation: "restore" },
      "Delete Compiler review": { operation: "delete" },
    } as const;
    const [name, args] = Object.hasOwn(management, text)
      ? [
          "manage_subject",
          { exchangeId, ...management[text as keyof typeof management] },
        ]
      : text.startsWith("Find a Claude session in ")
        ? ["find_sessions", { exchangeId, cwd, adapter: "claude" }]
        : text === "Offer targets"
          ? [
              "ask_user",
              {
                exchangeId,
                question: "Which targets?",
                choices: ["Core", "Terminal"],
                multiple: true,
              },
            ]
          : text === "Core\nTerminal"
            ? ["subject_list", {}]
            : [
                "dispatch_to_subject",
                { exchangeId, newTopic: { title: "Inspect project", cwd } },
              ];
    const tool = {
      index: 0,
      id: "call",
      type: "function",
      function: {
        name,
        arguments: JSON.stringify(args),
      },
    };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const answer = exchangeId
      ? { tool_calls: [tool] }
      : { content: "Inspect project" };
    for (const [delta, finish_reason] of [
      [{ role: "assistant", ...answer }, null],
      [{}, exchangeId ? "tool_calls" : "stop"],
    ]) {
      res.write(
        "data: " +
          JSON.stringify({
            id: "m",
            object: "chat.completion.chunk",
            created: 1,
            model: data.model,
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          "\n\n",
      );
    }
    res.end("data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  return {
    requests,
    models: {
      fast: { model: "fast", baseUrl: "http://127.0.0.1:" + addr.port + "/v1" },
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
if (import.meta.main) console.log(JSON.stringify((await router()).models));
