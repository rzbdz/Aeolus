import assert from "node:assert/strict";
import { test } from "node:test";
import { append, describe, prose } from "../src/modules/topics/memory.ts";

test("a subject retains its initial goal and distinct earlier topics after a detour", () => {
  const initial = describe("one", "Design", "/private/projects/workshop");
  assert.equal(initial.project.text, "workshop");
  const first = append(initial, [
    { role: "request", text: "Choose a hinge" },
    { role: "reply", text: "The bracket fits" },
  ]);
  const next = append(first, [
    { role: "request", text: "Test the new temperature sensor" },
    { role: "reply", text: "Calibration is pending" },
    { role: "request", text: "Add a dashboard" },
  ]);
  assert.equal(first.history.length, 2);
  assert.equal(next.history.length, 5);
  assert.equal(next.history[1], first.reply);
  assert.equal(next.goal, first.request);
  assert.equal(next.request?.text, "Add a dashboard");
  assert.equal(next.reply?.text, "Calibration is pending");
  assert.equal(append(next, [{ role: "request", text: "   " }]), next);
});

test("redact before splitting long messages and keep evidence from the middle and tail", () => {
  const text =
    "valve ".repeat(35) + "levitation " + "sensor ".repeat(50) + "ultraviolet";
  const m = append(describe("a", "App", "/apps/demo"), [
    { role: "reply", text: text + " \n" + "🌕".repeat(250) },
  ]);
  assert.equal(m.goal, undefined);
  assert(m.history.length >= 4);
  assert(
    m.history.every((p) => p.text.isWellFormed() && [...p.text].length <= 192),
  );
  assert(m.history.some((p) => p.text.includes("levitation")));
  assert(m.history.some((p) => p.text.includes("ultraviolet")));
  assert.equal(
    prose(
      [
        "Topic",
        '<context-data kind="refs">private</context-data>',
        "https://example.test/private ~/private /tmp/private",
        "95651b24-1416-4c04-8910-bec0249fe840",
        "private@example.test",
        "api_key=not-a-real-secret",
        "```\nprivate\n```",
        "-----BEGIN PRIVATE KEY-----hidden",
      ].join(" "),
    ),
    "Topic",
  );
});
