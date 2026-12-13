import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, service, type Service } from "../src/bootstrap/services.ts";

test("validate the service graph before opening resources", async () => {
  const a = service("a", [], () => ({}));
  const link = (name: string, dep: string): Service => ({
    ...a,
    name,
    needs: [dep],
  });
  await assert.rejects(mount([a, a]), /Duplicate service: a/);
  await assert.rejects(mount([link("a", "missing")]), /a -> missing/);
  await assert.rejects(mount([link("a", "b"), link("b", "a")]), /a -> b -> a/);
});

test("optional failures are isolated, required failures roll back and consumers close first", async () => {
  const log: string[] = [];
  const store = service("store", [], () => ({ id: 1 }), {
    stop() {
      log.push("store");
    },
  });
  const reader = service<{ store: { id: number } }, "store">(
    "reader",
    ["store"],
    ({ store }) => {
      assert.equal(store.id, 1);
      return {};
    },
    {
      stop() {
        log.push("reader");
      },
    },
  );
  const failure = service(
    "broken",
    [],
    () => {
      throw Error("boom");
    },
    { optional: true },
  );
  const dependent = {
    ...reader,
    name: "waiting",
    needs: ["broken"],
    optional: true,
  };
  const app = await mount([reader, store, dependent, failure], (m) =>
    log.push(m),
  );
  assert.match(log[0], /broken.*boom/);
  assert.match(log[1], /waiting.*unavailable/);
  await app.stop();
  assert.deepEqual(log.slice(-2), ["reader", "store"]);
  await assert.rejects(mount([store, { ...failure, optional: false }]), /boom/);
  assert.equal(log.length, 5);
});

import {
  Architects,
  type ArchitectModule,
  type Spec,
} from "../src/modules/architects/index.ts";
import type { Config } from "../src/core/config.ts";

test("architect registration is lazy and independent of the built-in providers", async () => {
  const stub: ArchitectModule = {
    id: "sample",
    capabilities: { resume: true, liveAppend: false },
    open: () => ({
      bin: "sample",
      args: [],
      input: () => "",
      read: () => undefined,
      cancel: "SIGINT",
    }),
    readQuota: async () => ({ state: "available", checkedAt: 1, windows: [] }),
  };
  let loads = 0;
  const catalog = new Architects([
    [
      "sample",
      () => {
        loads++;
        return stub;
      },
    ],
    [
      "unused",
      () => {
        throw Error("disabled");
      },
    ],
  ]);
  const cfg = {
    architect: { adapter: "sample", enabled: ["sample"] },
  } as Config;
  assert.deepEqual(catalog.enabled(cfg), [stub]);
  assert.equal(catalog.open({ adapter: "sample" } as Spec).bin, "sample");
  assert.equal(loads, 1);
  assert.throws(
    () =>
      new Architects([
        ["sample", () => stub],
        ["sample", () => stub],
      ]),
    /Duplicate/,
  );
  assert.throws(
    () => new Architects([["other", () => stub]]).get("other"),
    /mismatch/,
  );
});

test("Codex rotates its instruction fingerprint when delegation is disabled", () => {
  const codex = new Architects().get("codex");
  assert.equal(codex.sessionKey!(), codex.sessionKey!(undefined, true));
  assert.equal(codex.sessionKey!(), codex.sessionKey!(undefined, false));
  assert.notEqual(
    codex.sessionKey!("assigned"),
    codex.sessionKey!("assigned", false),
  );
});
