import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { git, sourceRoot, versionInfo } from "../src/core/version.ts";

const { version, commit, dirty } = versionInfo();
if (version !== process.env.CARGO_PKG_VERSION)
  throw Error("Sync tui/Cargo.toml with the version in package.json");

console.log("cargo:rustc-env=AEOLUS_REVISION=" + (commit ?? "unknown"));
console.log("cargo:rustc-env=AEOLUS_SUFFIX=" + (dirty ? "-dirty" : ""));

function watch(path: string) {
  const file = resolve(sourceRoot, path);
  if (!/[\r\n]/.test(file)) console.log("cargo:rerun-if-changed=" + file);
}

for (const file of [
  "package.json",
  "src/core/version.ts",
  "tui/build.ts",
  "tui/build.rs",
])
  watch(file);

// Track the worktree index and branch tip as well as unstaged edits.
// Resolve Git paths through Git so linked worktrees use the right index.
if (commit) {
  for (const file of git(sourceRoot, "ls-files", "-z").split("\0"))
    if (file) watch(file);
  const head = git(
    sourceRoot,
    "rev-parse",
    "--symbolic-full-name",
    "HEAD",
  ).trim();
  for (const name of new Set(["HEAD", head, "index", "packed-refs"])) {
    const path = git(sourceRoot, "rev-parse", "--git-path", name).trim();
    if (existsSync(resolve(sourceRoot, path))) watch(path);
  }
}
