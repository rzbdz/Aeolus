import test from "node:test";
import assert from "node:assert/strict";
import { Agent } from "@earendil-works/pi-agent-core";
import {
  createModels,
  fauxProvider,
  fauxAssistantMessage,
  fauxToolCall,
} from "@earendil-works/pi-ai";

test("Pi: isolated contexts and no second inference after dispatch", async () => {
  const f = fauxProvider();
  const models = createModels();
  models.setProvider(f.provider);
  f.setResponses([
    fauxAssistantMessage([fauxToolCall("dispatch", {})], {
      stopReason: "toolUse",
    }),
    fauxAssistantMessage("hello"),
  ]);
  let calls = 0;
  const make = () =>
    new Agent({
      streamFn: models.streamSimple.bind(models),
      initialState: {
        model: f.getModel(),
        tools: [
          {
            name: "dispatch",
            label: "dispatch",
            description: "dispatch",
            parameters: { type: "object", properties: {} },
            execute: async () => {
              calls++;
              return {
                content: [{ type: "text", text: "queued" }],
                details: {},
              };
            },
          },
        ],
      },
      finishTurn: () => ({ action: "end" }),
    });
  const a = make(),
    b = make();
  await a.prompt("private task");
  assert.equal(calls, 1);
  assert.equal(f.state.callCount, 1);
  await b.prompt("hi");
  assert(!JSON.stringify(b.state.messages).includes("private task"));
  assert.match(JSON.stringify(b.state.messages), /hello/);
});
