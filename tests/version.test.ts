import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { displayVersion, git, versionInfo } from "../src/core/version.ts";

test("revision follows tracked changes in the source checkout only", (t) => {
  const root = mkdtempSync(join(tmpdir(), "aeolus-version-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const version = "1.2.3-dev";
  writeFileSync(join(root, "package.json"), JSON.stringify({ version }));
  const unknown = { version, commit: null, dirty: null };
  assert.deepEqual(versionInfo(root), unknown);
  assert.equal(displayVersion(unknown), version);
  git(root, "init", "-q");
  assert.deepEqual(versionInfo(root), unknown);
  git(root, "add", "package.json");
  git(
    root,
    "-c",
    "user.name=Example",
    "-c",
    "user.email=test@example.org",
    "commit",
    "--no-gpg-sign",
    "-qm",
    "initial",
  );
  const clean = versionInfo(root);
  assert.match(clean.commit!, /^[a-f0-9]{7,}$/);
  assert.equal(clean.dirty, false);
  assert.equal(displayVersion(clean), `${version} (${clean.commit})`);
  assert.equal(displayVersion({ ...clean, version: "1.2.3" }), "1.2.3");
  const file = join(root, "notes");
  writeFileSync(file, "untracked");
  assert.deepEqual(versionInfo(root), clean);
  git(root, "add", "notes");
  assert.equal(
    displayVersion(versionInfo(root)),
    `${version} (${clean.commit}-dirty)`,
  );
  git(root, "reset", "-q", "HEAD", "--", "notes");
  writeFileSync(join(root, "package.json"), '{"version":"1.2.3"}');
  assert.equal(
    displayVersion(versionInfo(root)),
    `1.2.3 (${clean.commit}-dirty)`,
  );
  git(root, "restore", "package.json");
  assert.deepEqual(versionInfo(root), clean);
});
