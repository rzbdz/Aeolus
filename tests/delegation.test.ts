import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { calls, setup } from "./fixture.ts";
import { compile } from "../src/control/policy.ts";
const tool = (name: string) => ({
  command: process.execPath,
  args: [
    "-e",
    `process.stdin.on('data',d=>{require('node:fs').appendFileSync("jobs","${name}:"+d+"\\n");setTimeout(()=>{if(String(d)==='bad')process.exit(2);console.log("evidence "+d)},900)})`,
  ],
});
const executors = { a: tool("a"), b: tool("b") };
const yaml =
  "assignments:\n  code: {scope: Modify source files, executor: a}\n  tests: {scope: tests, executor: b}\n";
test("validate aliases, schemas and fixed + generated instructions", () => {
  const config = { dir: "", architect: { adapter: "claude" }, executors };
  for (const invalid of [
    "not-a-map",
    "a: true",
    "assignments: []",
    "assignments: {bad: null}",
    "requireDelegation: true",
    "requireDelegation: no",
    "assignments: {a: {scope: '',executor: a}}",
    yaml + yaml,
    yaml.replace("executor: b", "executor: missing"),
  ])
    assert.throws(() => compile(invalid, config));
  assert.equal(compile("{}", config).instructions, "");
  const x = compile(yaml + "requireDelegation: true", config);
  assert(x.required);
  assert.match(x.instructions, /including minor changes/);
  assert.match(x.instructions, /very small changes yourself/);
  assert(!x.instructions.includes(process.execPath));
});
