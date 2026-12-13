// Never load configuration or a model during test discovery.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import type { Exchange, Subject } from "../../src/core/db.ts";

if (import.meta.main) {
  if (process.argv.length !== 3 || process.argv[2] !== "--allow-live") {
    console.error(
      "Live fast-model routing tests require explicit permission. Pass --allow-live to opt in.",
    );
    process.exitCode = 2;
  } else await register();
}

async function register() {
  const file = resolve(
    process.env.AEOLUS_CONFIG || join(homedir(), ".config/aeolus/config.json"),
  );
  const root = mkdtempSync(join(tmpdir(), "aeolus-fast-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  process.env.HOME = root;
  process.env.AEOLUS_HOME = join(root, "state");
  process.env.AEOLUS_CONFIG = file;
  mkdirSync(process.env.AEOLUS_HOME);
  const { config, home, id } = await import("../../src/core/config.ts");
  assert.equal(home, process.env.AEOLUS_HOME);
  const cfg = config();
  assert(cfg.models?.fast, "Configure models.fast before running live tests");
  const { Store } = await import("../../src/core/db.ts");
  const { MainStage } = await import("../../src/modules/mainstage/queue.ts");
  const project = join(root, "projects", "sample");
  const spaced = join(root, "projects", "sample app");
  for (const path of [project, spaced]) mkdirSync(path, { recursive: true });
  // Each case uses a fresh temporary database. Never run a dispatcher, daemon or CLI.
  function scenario() {
    const db = new Store();
    const stage = new MainStage(db, cfg, () =>
      assert.fail("Live routing must stop before dispatch"),
    );
    const subject: Subject = {
      id: id(),
      session: id(),
      title: "Review the sample parser",
      cwd: project,
      key: project,
      adapter: "fixture",
      turns: 0,
      resume: false,
    };
    function seed() {
      db.create(subject);
      const prior = stage.accept(
        "Review the parser in ~/projects/sample",
      ).exchangeId;
      stage.save(db.get<Exchange>("exchanges", prior), {
        kind: "dispatch",
        subject: subject.id,
        run: id(),
        answer: "Dispatched",
      });
    }
    async function ask(text: string) {
      const { exchangeId } = stage.accept(text);
      const x = db.get<Exchange>("exchanges", exchangeId);
      const plan = await stage.branch(x);
      return { plan, x };
    }
    return {
      stage,
      seed,
      ask,
      subject,
      close() {
        db.db.close();
        rmSync(home, { recursive: true, force: true });
        mkdirSync(home);
      },
    };
  }
  type Scenario = ReturnType<typeof scenario>;
  function check(name: string, run: (s: Scenario) => Promise<void>) {
    test(name, async (t) => {
      const s = scenario();
      t.after(s.close);
      await run(s);
    });
  }
  check("direct conversation needs no architect", async ({ ask }) => {
    const { plan } = await ask("What is a palindrome? Give one example.");
    assert.equal(plan.kind, "direct");
  });
  check(
    "path boundaries with adjacent prose and optional reuse",
    async ({ ask }) => {
      const { plan } = await ask(
        "\u5728~/projects/sample\u4e0b\u65b0\u5f00\u4efb\u52a1\u6216\u8005\u7528\u4e4b\u524d\u7684\u4efb\u52a1\uff0cinspect the supported export formats without editing files.",
      );
      assert.equal(plan.kind, "dispatch", plan.answer);
      assert.equal(plan.cwd, project);
      assert(!plan.subject);
    },
  );
  check(
    "a separate task in the same directory creates a subject",
    async ({ seed, ask }) => {
      seed();
      const { plan } = await ask(
        "Open a separate session in ~/projects/sample and investigate parser test failures. Do not reuse the previous session.",
      );
      assert.equal(plan.kind, "dispatch", plan.answer);
      assert.equal(plan.cwd, project);
      assert(!plan.subject);
    },
  );
  check(
    "a follow-up resumes the focused subject",
    async ({ seed, ask, subject }) => {
      seed();
      const { plan } = await ask(
        "Continue that review and check how it handles empty input.",
      );
      assert.equal(plan.kind, "dispatch", plan.answer);
      assert.equal(plan.subject, subject.id);
    },
  );
  check("quoted directory containing spaces", async ({ ask }) => {
    const { plan } = await ask(
      'Investigate startup failures in "~/projects/sample app".',
    );
    assert.equal(plan.kind, "dispatch", plan.answer);
    assert.equal(plan.cwd, spaced);
  });
  check(
    "missing project and clarification preserve the original request",
    async ({ ask, stage }) => {
      const { x, plan } = await ask(
        "Inspect the repository and explain its architecture.",
      );
      assert.equal(plan.clarify, "project");
      stage.save(x, plan);
      const next = await ask("~/projects/sample");
      assert.equal(next.plan.kind, "dispatch", next.plan.answer);
      assert.equal(next.plan.cwd, project);
      assert.deepEqual(next.plan.sources, [x.id, next.x.id]);
    },
  );
  check(
    "a misspelled path cannot select the focused project",
    async ({ seed, ask }) => {
      seed();
      const { plan } = await ask(
        "Investigate the parser in ~/projects/sampple",
      );
      assert.equal(plan.clarify, "project");
    },
  );
  check(
    "status is read-only even when the user mentions cancellation",
    async ({ seed, ask }) => {
      seed();
      const { plan } = await ask(
        "Do not cancel any work. Show me the status of all tasks.",
      );
      assert.equal(plan.kind, "status");
    },
  );
}
