import { test } from "node:test";
import assert from "node:assert/strict";
import { LocalEncoder } from "../src/modules/topics/encoder.ts";

test("the packaged table can compare short passages without a connection", (t) => {
  const encoder = new LocalEncoder();
  t.after(() => encoder.close());
  const vec = encoder.embed("Reduce concurrent compilation workers")!;
  assert(vec && Math.abs(Math.hypot(...vec) - 1) < 0.001);
  const similarity = (text: string) =>
    encoder.embed(text)!.reduce((sum, n, i) => sum + n * vec[i], 0);
  assert(
    similarity("Limit parallel build jobs on the compiler host") >
      similarity("Paint the green cupboard"),
  );
  assert.equal(encoder.embed("  "), null);
  encoder.close();
  assert.equal(encoder.embed("example"), null);
});

test("encoder failure releases resources and falls back once without exposing text", (t) => {
  const log = t.mock.method(console, "error", () => {});
  let calls = 0,
    closed = 0;
  const encoder = new LocalEncoder(() => {
    calls++;
    return {
      embed() {
        throw Error("sensitive input");
      },
      close() {
        closed++;
      },
    };
  });
  assert.equal(encoder.embed(""), null);
  assert.equal(calls, 0);
  assert.equal(encoder.embed("private text"), null);
  assert.equal(encoder.embed("new text"), null);
  encoder.close();
  assert.deepEqual([calls, closed], [1, 1]);
  const missing = new LocalEncoder(() => {
    throw Error("private path");
  });
  assert.equal(missing.embed("example"), null);
  assert.equal(log.mock.callCount(), 2);
  assert.doesNotMatch(
    JSON.stringify(log.mock.calls.map((c) => c.arguments)),
    /private|sensitive/,
  );
});
