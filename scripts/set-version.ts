import { readFileSync, writeFileSync } from "node:fs";

// Accept exact SemVer values that also fit Cargo's numeric version fields.
function valid(version: string) {
  const match =
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(
      version,
    );
  if (!match) return false;
  return (
    match
      .slice(1, 4)
      .every(
        (n) => !/^0\d/.test(n) && n.length <= 20 && BigInt(n) < 2n ** 64n,
      ) && !match[4]?.split(".").some((id) => /^0\d+$/.test(id))
  );
}

function setVersion(version: string) {
  const targets = [
    ["package.json", /^(  "version": ")[^"]+"/gm],
    [
      "tui/Cargo.toml",
      /^(\[package\]\r?\nname = "aeolus-tui"\r?\nversion = ")[^"]+"/gm,
    ],
    [
      "tui/Cargo.lock",
      /^(\[\[package\]\]\r?\nname = "aeolus-tui"\r?\nversion = ")[^"]+"/gm,
    ],
  ] as const;

  // Check every target before writing. Leave other lockfile entries untouched.
  const edits = targets
    .map(([path, pattern]) => {
      const before = readFileSync(path, "utf8");
      if (before.match(pattern)?.length !== 1)
        throw Error(`Expected one Aeolus version in ${path}`);
      const after = before.replace(
        pattern,
        (_, prefix) => `${prefix}${version}"`,
      );
      if (path === "package.json" && JSON.parse(after).version !== version)
        throw Error("Invalid package version");
      return { path, before, after };
    })
    .filter(({ before, after }) => before !== after);

  const written = [];
  try {
    for (const edit of edits) {
      writeFileSync(edit.path, edit.after);
      written.push(edit);
    }
  } catch (error) {
    for (const edit of written) writeFileSync(edit.path, edit.before);
    throw error;
  }
}

try {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !valid(args[0]))
    throw Error("Usage: pnpm version:set <version> (e.g. 0.1.0 or 0.2.0-dev)");
  setVersion(args[0]);
  console.log("Aeolus version " + args[0]);
} catch (error) {
  console.error(String(error));
  process.exitCode = 1;
}
