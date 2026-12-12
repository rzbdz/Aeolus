import test from "node:test";
import assert from "node:assert/strict";
import { Agent } from "@earendil-works/pi-agent-core";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
} from "@earendil-works/pi-ai";

test("Pi fork: late branches cannot rewrite siblings or advance compression over a gap", async () => {
  const provider = fauxProvider(),
    models = createModels();
  models.setProvider(provider.provider);
  provider.setResponses([
    fauxAssistantMessage("B answer"),
    fauxAssistantMessage("A answer"),
    fauxAssistantMessage("both"),
  ]);
  const gate = Promise.withResolvers<void>();
  const turns = new Map<string, string | undefined>();
  const snapshots: string[] = [];
  async function run(text: string) {
    const snapshot = JSON.stringify([...turns]);
    snapshots.push(snapshot);
    turns.set(text, undefined);
    const agent = new Agent({
      initialState: { model: provider.getModel(), systemPrompt: snapshot },
      streamFn: models.streamSimple.bind(models),
    });
    if (text === "A") await gate.promise;
    await agent.prompt(text);
    turns.set(text, JSON.stringify(agent.state.messages.at(-1)?.content));
  }
  const a = run("A");
  await run("B");
  assert.match(snapshots[1], /A/);
  assert(!snapshots[0].includes("B"));
  assert.equal(
    [...turns.values()].findIndex((value) => !value),
    0,
  );
  assert.match(turns.get("B")!, /B answer/);
  gate.resolve();
  await a;
  await run("C");
  assert.match(snapshots[2], /A answer.*B answer/);
  assert.equal(provider.state.callCount, 3);
});
