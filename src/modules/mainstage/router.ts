import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Store, Run, Subject } from "../../core/db.ts";
import type { Exchange, Proposal } from "./types.ts";
import { workspace } from "../../core/config.ts";

type Clues = { ids?: string[]; urls?: string[]; names?: string[] };
type Topic = Subject & { clues?: Clues };
export type Plan = Pick<
  Exchange,
  | "kind"
  | "answer"
  | "subject"
  | "run"
  | "sources"
  | "prior"
  | "clarify"
  | "candidates"
> & {
  cwd?: string;
  title?: string;
  refs?: string[];
  questionId?: string;
};

const follow =
  /^(?:请)?(?:继续|接着|再查|再看|跟进|接下来|上一个|刚才的|改一下|不对|continue\b|follow up\b|keep going\b)/i;
const fresh =
  /(?:另外|另开|另起|新建事情|新的任务|新任务|new (?:topic|task)|separate task)/i;
const status =
  /^(?:查(?:询|看)?|看看?|显示|列出|现在|当前|所有|任务|事情|运行|的|一下|什么|\s)*(?:状态|进度|进展|待答|收件箱|有哪些事情|怎么样了|status|progress|inbox)[呢吗了？?。！!\s]*$/i;
const cancel =
  /^(?:请|帮我|请帮我)?(?:取消|停止|终止|停掉|cancel|stop)\s*(?:当前|这个|该|本次|此|the )?(?:运行|任务|事情|run|task)?[。！!\s]*$/i;
// A prefix such as "OK" can start an unrelated request. The whole reply
// must be a decision or a short option, including when suggested by Pi.
const decision =
  /^(?:(?:答|回复|回答|answer)\s*[:：]?\s*)?(?:同意|不同意|可以|不可以|好(?:的)?|不行|是的?|否|确定|确认|允许|拒绝|yes|no|ok|(?:(?:我)?选(?:择)?\s*)?(?:第?[一二三四五六七八九十0-9]{1,3}(?:项|个)?|[a-z]))[。.!！]?$/i;
const relative = /(?:^|[\s在])\.{1,2}\//;
// A trailing period or adjacent prose can follow a path. A literal path on
// disk takes precedence, and quoted paths never go through this heuristic.
function unquotedPath(raw: string) {
  const suffix =
    /(?<=[^/.])\.$|(?<=[^/])(?:(?:这个|该)(?:项目|仓库|目录|工程)|的(?:启动|日志|代码|项目|打包|问题|架构))[^/]*$/u;
  const shorter = raw.replace(suffix, "");
  if (shorter === raw) return raw;
  const absolute = raw.startsWith("~/") ? join(homedir(), raw.slice(2)) : raw;
  return existsSync(absolute) ? raw : shorter;
}
function paths(text: string) {
  const found = new Set<string>();
  for (const m of text.matchAll(
    /(?:^|[^\w.:/~])(?:["“`'](~?\/[^"”`'\n]+)["”`']|(~?\/[^\s,，。；;：:！？?!"”'`<>）)]+))/gu,
  ))
    found.add(m[1] ?? unquotedPath(m[2]));
  return [...found];
}
function word(text: string, name: string) {
  if (!name) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    "(?<![a-zA-Z0-9_-])" + escaped + "(?![a-zA-Z0-9_-])",
    "i",
  ).test(text);
}
function questionKey(r: Run) {
  return r.questionId ?? r.id;
}

export class Router {
  db: Store;
  x: Exchange;
  previous: Exchange[];
  topics: Topic[];
  active: Run[];
  questions: Run[];
  focus?: Topic;
  pending: boolean;
  matches: Topic[];
  explicit?: Topic;
  last?: Exchange;
  text: string;
  dirs: string[];
  constructor(db: Store, x: Exchange) {
    this.db = db;
    this.x = x;
    this.previous = db.all<Exchange>("exchanges").filter((p) => p.seq < x.seq);
    this.last = this.previous.findLast((p) => p.kind !== "status");
    const focus = this.previous.findLast(
      (p) => p.subject && ["dispatch", "answer"].includes(p.kind!),
    );
    this.pending = this.previous.some(
      (p) => p.seq > (focus?.seq ?? 0) && p.status !== "done",
    );
    this.topics = db.all<Topic>("subjects");
    this.focus = this.topics.find((t) => t.id === focus?.subject);
    this.text = x.text.trim();
    this.dirs = paths(this.text);
    this.active = db.active();
    this.questions = this.active.filter((r) => r.status === "waiting");
    const strong = this.topics.filter((t) =>
      [t.id, ...(t.clues?.ids ?? []), ...(t.clues?.urls ?? [])].some((n) =>
        word(this.text, n),
      ),
    );
    const names = (t: Topic) =>
      [t.title, ...(t.clues?.names ?? [])].filter((n) => word(this.text, n));
    this.matches = strong.length
      ? strong
      : this.topics.filter((t) => names(t).length);
    if (
      this.matches.length === 1 &&
      (strong.length || names(this.matches[0]).some((n) => n.length >= 6))
    )
      this.explicit = this.matches[0];
  }
  hints() {
    // Resolve IDs and paths locally. Only expose questions relevant to this turn.
    const candidates = this.matches.slice(0, 8).map((t) => t.id);
    return JSON.stringify({
      focus: this.focus?.id,
      candidates,
      questions: this.questions
        .filter(
          (r) => r.subject === this.focus?.id || candidates.includes(r.subject),
        )
        .slice(0, 4)
        .map((r) => ({
          questionId: questionKey(r),
          subject: r.subject,
          question: r.question?.slice(0, 240),
        })),
    });
  }
  ask(
    clarify: Exchange["clarify"],
    sources = [this.x.id],
    prior?: string,
  ): Plan {
    const choices = this.matches.length ? this.matches : this.topics;
    const answer =
      clarify === "project"
        ? "Specify the project directory using an absolute path or ~/ path."
        : clarify === "dependency"
          ? "The previous request has no subject yet. Wait or specify a subject ID."
          : clarify === "question"
            ? 'Reply using "answer QUESTION_ID TEXT".\n' +
              this.questions
                .map((r) => questionKey(r) + " · " + r.question)
                .join("\n")
            : (clarify === "cancel"
                ? "Specify the subject to cancel by ID.\n"
                : "Specify the subject to resume by ID.\n") +
              choices.map((t) => t.id + " · " + t.title).join("\n");
    return {
      kind: "clarify",
      clarify,
      answer,
      sources,
      prior,
      candidates:
        clarify === "subject" || clarify === "cancel"
          ? choices.map((t) => t.id)
          : undefined,
    };
  }
  inspect(id?: string, inbox = false): Plan {
    const runs = this.db.all<Run>("runs");
    const lines = this.topics
      .filter((t) => !id || t.id === id)
      .flatMap((t) => {
        const r = runs.findLast((r) => r.subject === t.id && !r.parent);
        if (inbox && r?.status !== "waiting") return [];
        const detail = r?.question
          ? questionKey(r) + " · " + r.question
          : id
            ? r?.result?.slice(-1500)
            : "";
        return [
          [t.id, t.title, t.cwd, r?.status ?? "idle", detail]
            .filter(Boolean)
            .join(" · "),
        ];
      });
    return {
      kind: "status",
      answer:
        lines.join("\n") ||
        (inbox ? "No pending questions" : "No matching subjects"),
    };
  }
  respond(r: Run): Plan {
    return {
      kind: "answer",
      subject: r.subject,
      run: r.id,
      questionId: questionKey(r),
    };
  }
  send(t: Topic, prior?: Exchange): Plan {
    // A remembered subject, even an explicit ID, cannot silently override
    // a different workspace in the current request.
    const sources = [...(prior?.sources ?? []), this.x.id];
    const ask = () => ({ ...this.ask("project", sources), subject: t.id });
    const dirs = new Set(this.dirs);
    if (prior?.clarify !== "project") {
      for (const id of prior?.sources ?? []) {
        for (const dir of paths(this.db.get<Exchange>("exchanges", id).text))
          dirs.add(dir);
      }
    } else if (!dirs.size) return ask();
    if (relative.test(this.text) || dirs.size > 1) return ask();
    try {
      for (const dir of dirs) if (workspace(dir).cwd !== t.cwd) return ask();
    } catch {
      return ask();
    }
    return { kind: "dispatch", subject: t.id, sources };
  }
  create(
    title: string,
    prior?: Exchange,
    suggested?: string,
    refs?: string[],
  ): Plan {
    const sources = [
      ...(prior?.sources ?? (prior ? [prior.id] : [])),
      this.x.id,
    ];
    const reply = prior?.kind === "direct" ? prior.id : prior?.prior;
    const ask = () => this.ask("project", sources, reply);
    if (relative.test(this.text)) return ask();
    let candidates = this.dirs;
    if (!candidates.length && prior?.kind === "direct")
      candidates = paths(prior.text);
    if (
      !candidates.length &&
      !prior &&
      /当前项目|这个项目|同一项目|current project/i.test(this.text)
    ) {
      candidates = [
        ...new Set(
          this.previous.flatMap((p) =>
            p.subject ? [this.db.subject(p.subject).cwd] : [],
          ),
        ),
      ];
    }
    if (
      candidates.length !== 1 ||
      /(?:参考|引用|示例|参照|reference)\s*~?\//i.test(this.text)
    )
      return ask();
    let cwd: string;
    try {
      cwd = workspace(candidates[0]).cwd;
    } catch {
      return {
        ...ask(),
        answer: `Cannot use directory ${candidates[0]}. Check the path and permissions. Quote paths containing spaces.`,
      };
    }
    // Never probe a path invented by the model. It may have copied a token
    // including trailing prose, but the user must have supplied that token.
    if (
      suggested &&
      suggested !== candidates[0] &&
      suggested !== cwd &&
      !(
        this.text.includes(suggested) &&
        unquotedPath(suggested) === candidates[0]
      )
    )
      return {
        ...ask(),
        answer:
          "The proposed directory differs from your request. Confirm the target.",
      };
    return {
      kind: "dispatch",
      cwd,
      title: title.slice(0, 80),
      sources,
      prior: reply,
      refs,
    };
  }

  // Resolve explicit control requests without a model. Everything else is a
  // proposal checked against the same immutable, pre-inference candidate set.
  resolve(proposal?: Proposal): Plan | undefined {
    const { text, explicit, last, x } = this;
    if (
      /^what(?: is|'s) (?:your|the) (?:current )?working directory[?.]?$/i.test(
        text,
      ) ||
      /^(?:请问)?(?:你|主台)(?:的)?(?:当前|现在)?(?:的)?工作目录(?:是(?:什么|哪里|哪儿|哪个目录)?)?[？?。]?$/u.test(
        text,
      )
    )
      return {
        kind: "direct",
        answer:
          "The console has no working directory. Start a subject with an absolute directory or ~/ path. Follow-ups reuse that directory.",
      };
    const stripped = this.matches
      .reduce((s, t) => {
        const labels = [
          t.id,
          ...(t.clues?.ids ?? []),
          ...(t.clues?.urls ?? []),
          t.title,
          ...(t.clues?.names ?? []),
        ];
        const label = labels.find((name) => word(s, name));
        return label ? s.replace(label, "") : s;
      }, text)
      .trim();
    if (status.test(text) || status.test(stripped))
      return this.inspect(explicit?.id, /待答|收件箱|inbox/i.test(text));
    const stop =
      cancel.test(text) ||
      (cancel.test(stripped) &&
        ((explicit && text.includes(explicit.id)) ||
          /^(?:请|帮我|请帮我)?(?:取消|停止|终止|停掉|cancel|stop)/i.test(
            text,
          ))) ||
      (this.previous.at(-1)?.clarify === "cancel" &&
        explicit?.id === text &&
        this.previous.at(-1)?.candidates?.includes(text));
    if (
      /(?:不要|别|不用|不必|do not|don.t)\s*(?:取消|停止|cancel|stop)/i.test(
        text,
      )
    )
      return { kind: "status", answer: "No cancellation requested." };
    if (stop) {
      const target = explicit ?? (this.matches.length ? undefined : this.focus);
      const runs = this.active.filter(
        (r) => !r.parent && (!target || r.subject === target.id),
      );
      if ((this.matches.length && !explicit) || runs.length > 1)
        return this.ask("cancel");
      const r = runs[0];
      return r
        ? { kind: "cancel", subject: r.subject, run: r.id }
        : { kind: "status", answer: "No cancellable run" };
    }
    const named = this.questions.filter(
      (r) => word(text, questionKey(r)) || explicit?.id === r.subject,
    );
    if (named.length > 1) return this.ask("question");
    const target = named[0];
    if (target && word(text, questionKey(target))) {
      // An explicit question ID also permits a free-form answer. A bare
      // reference or a question about the prompt is not a decision.
      const offset = text
        .toLowerCase()
        .indexOf(questionKey(target).toLowerCase());
      const prefix = text.slice(0, offset).trim();
      const content = text.slice(offset + questionKey(target).length);
      const body = content
        .trim()
        .replace(/^(?:回答|回复|答|answer)?\s*[:：]?\s*/i, "");
      if (
        !/^(?:(?:回答|回复|答|answer)\s*[:：]?)?$/i.test(prefix.trim()) ||
        !body ||
        /[?？]|^(?:请)?(?:查看|说明|解释|为什么|如何|不要回答|别回答|状态|进度|show\b|explain\b|status\b)/i.test(
          body,
        ) ||
        this.matches.some((t) => t.id !== target.subject) ||
        (!prefix &&
          !decision.test(body) &&
          !/^(?:使用|选择|采用|选用|use\b|choose\b)/i.test(body)) ||
        /什么意思|什么含义|[吗呢么]$/.test(body)
      )
        return this.ask("question");
      return this.respond(target);
    }
    const reply = target ? text.replace(target.subject, "").trim() : text;
    if (this.questions.length && decision.test(reply)) {
      if (target) return this.respond(target);
      if (!explicit)
        return this.questions.length === 1
          ? this.respond(this.questions[0])
          : this.ask("question");
    }
    if (this.matches.length > 1 && !fresh.test(text))
      return this.ask("subject");
    // Multiple clients can answer the same clarification before any of
    // their replies merge. Bind each to the committed question, then let the
    // transaction claim its source ID exactly once.
    const committed = this.previous.findLast(
      (p) => p.status === "done" && p.kind !== "status",
    );
    if (explicit && !fresh.test(text)) {
      if (committed?.clarify === "subject" && text === explicit.id) {
        if (!committed.candidates?.includes(explicit.id))
          return this.ask("subject");
        return this.send(explicit, committed);
      }
      return this.send(explicit);
    }
    if (
      committed?.clarify === "project" &&
      /^(?:(?:项目|目录|路径|目标|就是|是|在|用|工作区|project|cwd|path|[\s:：])*)["“`']?(?:~?|\.{1,2})\//i.test(
        text,
      ) &&
      !fresh.test(text)
    ) {
      if (committed.subject)
        return this.send(this.db.subject(committed.subject), committed);
      const origin = this.db.get<Exchange>("exchanges", committed.sources![0]);
      return this.create(origin.text, committed);
    }
    if (!fresh.test(text) && follow.test(text)) {
      if (this.pending) return this.ask("dependency");
      if (this.matches.length) return this.ask("subject");
      if (
        last?.kind === "direct" &&
        /^(不对|继续查|改一下|深入|continue investigating\b)/i.test(text)
      )
        return this.create(last.text, last);
      if (this.focus) return this.send(this.focus);
      return this.ask("subject");
    }
    if (!proposal) return;
    if ("exchangeId" in proposal && proposal.exchangeId !== x.id)
      throw Error("Mismatched console exchange");
    switch (proposal.name) {
      case "direct":
        return { kind: "direct", answer: proposal.text };
      case "subject_list":
        return this.inspect();
      case "subject_detail":
        return this.inspect(proposal.subjectId);
      case "inbox_list":
        return this.inspect(undefined, true);
      case "cancel_run":
        throw Error("Cancellation requires an explicit request to stop");
      case "answer_question":
        // Every admissible answer was already resolved above. Never grant
        // approval based on a model inference or its rewritten answer.
        return this.ask("question");
      case "dispatch_to_subject": {
        const { subjectId, newTopic, includePriorAnswer, refs } = proposal;
        if (!!subjectId === !!newTopic)
          throw Error("Specify exactly one dispatch target");
        if (subjectId) {
          const t = this.topics.find((t) => t.id === subjectId);
          if (
            !t ||
            fresh.test(text) ||
            (this.focus !== t && !this.matches.includes(t))
          )
            return this.ask("subject");
          return { ...this.send(t), refs };
        }
        if (this.matches.length && !fresh.test(text))
          return this.ask("subject");
        if (this.pending && /刚才|上一|那个|结果|previous/i.test(text))
          return this.ask("dependency");
        return this.create(
          newTopic!.title,
          includePriorAnswer && last?.kind === "direct" ? last : undefined,
          newTopic!.cwd,
          refs,
        );
      }
    }
  }
}
