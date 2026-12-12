import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const sourceRoot = join(import.meta.dirname, "../..");

export function git(root: string, ...args: string[]) {
  // A caller may be running inside a hook for an unrelated repository.
  return execFileSync("git", ["--no-optional-locks", ...args], {
    cwd: root,
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 3000,
  });
}

export function versionInfo(root = sourceRoot) {
  const { version }: { version: string } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const unknown = { version, commit: null, dirty: null };
  // A source archive may itself be unpacked inside another checkout.
  if (!existsSync(join(root, ".git"))) return unknown;
  try {
    const commit = git(root, "rev-parse", "--short=7", "HEAD").trim();
    const dirty = git(root, "status", "-uno", "--porcelain").length > 0;
    return { version, commit, dirty };
  } catch {
    return unknown;
  }
}

export function displayVersion({
  version,
  commit,
  dirty,
}: ReturnType<typeof versionInfo>) {
  if (!commit || (!dirty && !version.includes("-"))) return version;
  return `${version} (${commit}${dirty ? "-dirty" : ""})`;
}
