// Run against an installed Cordis package, without starting Aeolus or a CLI.
import assert from "node:assert/strict";
import type { Context as Root } from "cordis";
const { Context }: typeof import("cordis") = await import(
  process.argv[2] ?? "cordis"
);
const root = new Context();
const lifecycle: string[] = [];
const db = {};
try {
  const reader = root.plugin({
    name: "reader",
    inject: ["store"],
    apply(ctx: Root) {
      assert.equal(ctx.get("store"), db);
      lifecycle.push("ready");
      return () => {
        lifecycle.push("reader stopped");
      };
    },
  });
  await reader;
  assert.equal(lifecycle.length, 0);
  await root.plugin({
    name: "provider",
    apply(ctx: Root) {
      ctx.provide("store", db);
      return () => {
        lifecycle.push("store stopped");
      };
    },
  });
  await reader;
  assert.deepEqual(lifecycle, ["ready"]);
} finally {
  await root.fiber.dispose();
}
assert.deepEqual(lifecycle, ["ready", "reader stopped", "store stopped"]);
console.log("Dependency activation and ordered cleanup passed.");
