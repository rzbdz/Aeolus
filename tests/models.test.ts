import test from "node:test";
import assert from "node:assert/strict";
import { loadModels } from "../src/core/models.ts";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("central model definitions use local credentials, no eager reasoning access", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "models-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fast = {
    apiKeyEnv: "AEOLUS_TEST_TOKEN",
    model: "fast",
    baseUrl: "http://127.0.0.1:9",
    contextWindow: 12000,
    maxTokens: 2000,
    compression: {
      headroomTokens: 900,
      thresholdRatio: 0.85,
      retainRatio: 0.2,
    },
  };
  const cfg = loadModels(dir, {
    fast,
    reasoning: { ...fast, model: "reasoning", apiKeyEnv: "OTHER_KEY" },
  });
  assert.equal(cfg.fast.threshold, 9100);
  assert.equal(cfg.fast.retain, 2000);
  assert.equal(cfg.fast.key(), undefined);
  const file = join(dir, "credentials.env");
  writeFileSync(file, "AEOLUS_TEST_TOKEN=fixture\n", { mode: 0o600 });
  assert.equal(cfg.fast.key(), "fixture");
  assert.equal(cfg.reasoning?.key(), undefined);
  assert(!JSON.stringify(cfg).includes("fixture"));
  chmodSync(file, 0o644);
  assert.throws(() => cfg.fast.key(), /0600/);
  process.env.AEOLUS_TEST_TOKEN = "environment";
  try {
    assert.equal(cfg.fast.key(), "environment");
  } finally {
    delete process.env.AEOLUS_TEST_TOKEN;
  }
  const other = loadModels(dir, {
    fast: { model: "local", baseUrl: "https://example.invalid" },
  });
  assert.equal(other.reasoning, undefined);
  assert.equal(other.fast.key(), undefined);
  const lazy = loadModels(dir, {
    fast,
    reasoning: { ...fast, baseUrl: "bad" },
  });
  assert.equal(lazy.fast.model, "fast");
  assert.throws(() => lazy.reasoning);
  assert.throws(() => loadModels(dir, { fast, unknown: fast } as any));
  for (const change of [
    { model: "" },
    { baseUrl: "http://example.org" },
    { baseUrl: "https://user:pass@example.org" },
    { baseUrl: "https://example.org?key=bad" },
    { apiKeyEnv: "x y" },
    { maxTokens: 0 },
    { contextWindow: 10 },
    { compression: { thresholdRatio: -1 } },
    { api: "other" },
  ])
    assert.throws(() =>
      loadModels(dir, { fast: { ...fast, ...change } as any }),
    );
});
