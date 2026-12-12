import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";

function checkout(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "aeolus-set-version-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "tui"));
  const paths = ["package.json", "tui/Cargo.toml", "tui/Cargo.lock"];
  for (const path of paths) copyFileSync(path, join(cwd, path));
  const read = () => paths.map((path) => readFileSync(join(cwd, path), "utf8"));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [resolve("scripts/set-version.ts"), ...args], {
      cwd,
      encoding: "utf8",
    });
  return { cwd, read, run };
}

test("version changes are reversible and preserve unrelated dependencies", (t) => {
  const { read, run } = checkout(t);
  const original = read();
  const current = JSON.parse(original[0]).version;
  for (const version of [
    "0.1.0",
    "0.2.0-dev",
    "1.0.0-rc.1+build.01",
    current,
  ]) {
    const result = run(version);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(read(), [
      original[0].replace(`"version": "${current}"`, `"version": "${version}"`),
      ...original
        .slice(1)
        .map((text) =>
          text.replace(
            `name = "aeolus-tui"\nversion = "${current}"`,
            `name = "aeolus-tui"\nversion = "${version}"`,
          ),
        ),
    ]);
  }
  assert.equal(run(current).status, 0);
  assert.deepEqual(read(), original);
});

test("invalid versions and missing or extra arguments leave all files intact", (t) => {
  const { read, run } = checkout(t);
  const original = read();
  for (const args of [
    [],
    ["1.2.3", "extra"],
    ["v1.2.3"],
    ["1.2"],
    ["01.2.3"],
    ["1.2.3-01"],
    ["1.2.3-rc..1"],
    ["1.0.0+bad_id"],
    ["18446744073709551616.0.0"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage: pnpm version:set/);
    assert.deepEqual(read(), original);
  }
});

test("a missing or duplicate TUI lock entry prevents partial updates", (t) => {
  const { cwd, read, run } = checkout(t);
  const entry = '[[package]]\nname = "aeolus-tui"\nversion = "1.0.0"\n';
  for (const lock of [entry.replace("aeolus-tui", "other"), entry.repeat(2)]) {
    writeFileSync(join(cwd, "tui/Cargo.lock"), lock);
    const before = read();
    const result = run("9.8.7");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tui\/Cargo.lock/);
    assert.deepEqual(read(), before);
  }
});

test("a denied lockfile write rolls back both manifests", (t) => {
  const { cwd, read } = checkout(t);
  const before = read();
  const result = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=*",
      "--allow-fs-write=" + join(cwd, "package.json"),
      "--allow-fs-write=" + join(cwd, "tui/Cargo.toml"),
      resolve("scripts/set-version.ts"),
      "9.8.7-dev",
    ],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /allow-fs-write/);
  assert.deepEqual(read(), before);
});
