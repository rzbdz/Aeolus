import { homedir } from "node:os";
import { resolve } from "node:path";

const marker = /(?:^|[^\w.:/~])(?:~|\.{1,2})?\//u;

function bounded(text: string, at: number, path: string, reference = false) {
  const before = text[at - 1];
  const end = at + path.length;
  if (before && ['"', "'", "`", "“"].includes(before)) {
    const close = before === "“" ? "”" : before;
    return text[end] === close && !path.includes(close);
  }
  if (reference && /\s/u.test(path)) return false;
  return (
    !/[\w.:/~+-]/.test(before ?? "") &&
    !/^[\w/~+-]|^\.[\w.]/.test(text.slice(end, end + 2))
  );
}

// Verify a proposed span without deriving a project name from prose.
// A model may omit adjacent prose, but cannot substitute a parent, a
// sibling, a URL fragment or one of several conflicting workspaces.
export function pathEvidence(text: string, cwd?: string) {
  if (!cwd) return !marker.test(text);
  if (!(cwd.startsWith("/") || cwd.startsWith("~/"))) return false;
  const offset = text.indexOf(cwd);
  if (offset < 0 || !bounded(text, offset, cwd)) return false;
  const before = text.slice(0, offset),
    after = text.slice(offset + cwd.length);
  return !marker.test(before) && !marker.test(after);
}

export function workspaceMention(text: string, cwd: string) {
  if (pathEvidence(text, cwd)) return cwd;
  const home = homedir();
  if (cwd.startsWith(home + "/")) {
    const alias = "~" + cwd.slice(home.length);
    if (pathEvidence(text, alias)) return alias;
  }
}

// A path somewhere in a new question is not permission to run an old task.
export function directoryReply(text: string, cwd?: string) {
  return (
    !!cwd &&
    [
      cwd,
      '"' + cwd + '"',
      "'" + cwd + "'",
      "`" + cwd + "`",
      "“" + cwd + "”",
    ].includes(text)
  );
}

// Mask complete, literal reference spans only for the workspace check.
// Never open the paths, rewrite the request or let a reference hide a
// registered project. A repeated path can occur in many stack frames.
export function withoutReferences(
  text: string,
  refs: string[] | undefined,
  subjects: readonly { cwd: string }[],
) {
  if (!refs?.length) return text;
  const projects = new Set(subjects.map((s) => s.cwd));
  const spans: [number, number][] = [];
  for (const ref of new Set(refs)) {
    if (
      directoryReply(text.trim(), ref) ||
      !/^(?:~|\.{1,2})?\/[^/\s]/u.test(ref) ||
      /\p{Cc}/u.test(ref) ||
      marker.test(ref.slice(ref.indexOf("/") + 1))
    )
      return;
    const absolute = ref.startsWith("~/")
      ? resolve(homedir(), ref.slice(2))
      : ref.startsWith("/")
        ? resolve(ref)
        : undefined;
    if (absolute && projects.has(absolute)) return;
    const count = spans.length;
    for (
      let at = text.indexOf(ref);
      at >= 0;
      at = text.indexOf(ref, at + ref.length)
    ) {
      if (!bounded(text, at, ref, true)) continue;
      spans.push([at, at + ref.length]);
    }
    if (spans.length === count) return;
  }
  let cursor = 0;
  let remaining = "";
  for (const [start, end] of spans.sort(([a], [b]) => a - b)) {
    if (start < cursor) return;
    remaining += text.slice(cursor, start) + " ";
    cursor = end;
  }
  remaining += text.slice(cursor);
  if (remaining.trim()) return remaining;
}
