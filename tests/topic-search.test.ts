import assert from "node:assert/strict";
import { test } from "node:test";
import { append, describe, type Memory } from "../src/modules/topics/memory.ts";
import { TopicSearch, shortlist } from "../src/modules/topics/search.ts";

const signal = new AbortController().signal;
function thread(
  id: string,
  text: string,
  title = "General",
  project = "studio",
) {
  return append(describe(id, title, "/private/" + project), [
    { role: "request", text },
  ]);
}

test("a semantic paraphrase can recover an old subject among hundreds of newer discussions", async (t) => {
  const index = new TopicSearch();
  t.after(() => index.close());
  const original = thread(
    "old",
    "Fix duplicate notification delivery after retries",
  );
  const older = append(original, [
    { role: "request", text: "Check the window focus instead" },
  ]);
  const subjects = Array.from({ length: 500 }, (_, n) =>
    thread(
      String(n),
      "Inspect the motor controller, bearing " + n,
      "Calibration " + n,
    ),
  );
  const all = [...subjects, older];
  const result = await index.find(
    "The alerts are still being sent twice",
    all,
    signal,
  );
  assert.equal(result[0].subjectId, older.id);
  assert(result[0].terms.includes("notification"));
  assert(result.length <= shortlist);
  assert.equal(
    (await index.find("Inspect the motor controller", all, signal)).length,
    shortlist,
  );
  assert.deepEqual(await index.find("...", all, signal), []);
  assert.deepEqual(await index.find("Nothing", [], signal), []);
});

test("one busy subject cannot monopolize candidates or disclose a private passage", async (t) => {
  const index = new TopicSearch();
  t.after(() => index.close());
  const subject = thread("a", "Install pressure transducer");
  const all = [
    append(
      subject,
      Array.from({ length: 50 }, () => ({
        role: "reply",
        text: "Need to calibrate the pressure transducer /private/workspace user@host.test api_key=privateonly",
      })),
    ),
    thread("b", "Replace the pressure transducer battery"),
    thread("c", "Publish music to streaming services"),
  ];
  const matches = await index.find(
    "Recalibrate the pressure transducer",
    all,
    signal,
  );
  assert.deepEqual(
    new Set(matches.map((m) => m.subjectId)),
    new Set(["a", "b"]),
  );
  assert.equal(matches.length, 2);
  assert(matches.every((m) => m.terms.length <= 5));
  assert.doesNotMatch(
    JSON.stringify(matches),
    /Need to|private|workspace|host|api_key/,
  );
});

test("lexical fallback retrieves identifiers, project labels and historical topics with no vector file", async () => {
  let encoded: string[] = [];
  const index = new TopicSearch({
    embed(text) {
      encoded.push(text);
      return null;
    },
    close() {},
  });
  const first = thread("a", "Check detector QX391", "Equipment", "weather");
  const second = thread(
    "b",
    "Fix the purchase receipts",
    "Accounting",
    "ledger",
  );
  const docs = [first, second];
  const hits = async (query: string, subjects: Memory[] = docs) =>
    (await index.find(query, subjects, signal)).map((m) => m.subjectId);
  assert.deepEqual(await hits("inspect QX391"), ["a"]);
  assert.deepEqual(await hits("Weather"), ["a"]);
  assert.deepEqual(await hits("Receipts"), ["b"]);
  assert.deepEqual(await hits("Accounting"), ["b"]);
  assert.deepEqual(await hits("Continue"), []);
  assert.equal(encoded.filter((s) => s === "Equipment").length, 1);
  encoded = [];
  const next = append(first, [{ role: "reply", text: "Calibrated altimeter" }]);
  assert.deepEqual(await hits("Altimeter", [next, second]), ["a"]);
  assert.deepEqual(encoded, ["Altimeter", "Calibrated altimeter"]);
  assert.deepEqual(await hits("QX391", [next, second]), ["a"]);
});

test("aborting a cold index never returns partial matches", async (t) => {
  const controller = new AbortController();
  const index = new TopicSearch({
    embed() {
      controller.abort();
      return null;
    },
    close() {},
  });
  const docs = [thread("sample", "A shared task")];
  await assert.rejects(index.find("shared", docs, controller.signal), {
    name: "AbortError",
  });
  await assert.rejects(index.find("shared", docs, controller.signal), {
    name: "AbortError",
  });
  t.after(() => index.close());
});

test("similar reports keep the two strongest choices without crowding out other explanations", async (t) => {
  const index = new TopicSearch();
  t.after(() => index.close());
  const chart = thread("chart", "Rotate chart labels to stop text collisions");
  const repeated = Array.from({ length: 30 }, (_, i) =>
    thread("display" + i, "lighting fix a screen bug"),
  );
  const found = await index.find(
    "Fix overlapping captions on the graph",
    [...repeated, chart],
    signal,
  );
  assert.equal(found.length, shortlist);
  assert.deepEqual(
    found.slice(0, 2).map((m) => m.subjectId),
    ["display0", "display1"],
  );
  assert(found.some((m) => m.subjectId === "chart"));
});

test("a literal project label helps distinguish the same task without losing its terms", async (t) => {
  const index = new TopicSearch();
  t.after(() => index.close());
  const task = "Calibrate the wind tunnel";
  const found = await index.find(
    "Check the wind tunnel in West-Lab",
    [
      thread("elsewhere", task, "Tests", "east-lab"),
      thread("other", "Inspect a motor", "Tests", "west-lab"),
      thread("wanted", task, "Tests", "west-lab"),
    ],
    signal,
  );
  assert.equal(found[0].subjectId, "wanted");
  assert(found[0].terms.includes("tunnel"));
  assert.equal(found[0].project, "west-lab");
  assert(!found.find((m) => m.subjectId === "elsewhere")?.project);
  assert.doesNotMatch(JSON.stringify(found), /private|east-lab/);
});
