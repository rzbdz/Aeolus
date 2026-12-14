// Never load configuration or a model during test discovery.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import type { Exchange, Subject } from "../../src/core/db.ts";

if (import.meta.main) {
  const followUps = process.argv[3] === "--follow-ups";
  const management = process.argv[3] === "--management";
  if (
    process.argv.length !== (management ? 5 : followUps ? 4 : 3) ||
    (management && !/^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(process.argv[4])) ||
    process.argv[2] !== "--allow-live"
  ) {
    console.error(
      "Live fast-model routing tests require explicit permission. Pass --allow-live to opt in.",
    );
    process.exitCode = 2;
  } else await register(followUps, management ? process.argv[4] : undefined);
}

async function register(followUps: boolean, managementModel?: string) {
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
  const { createModelService } =
    await import("../../src/modules/models/index.ts");
  const project = join(root, "projects", "sample");
  const spaced = join(root, "projects", "sample app");
  for (const path of [project, spaced]) mkdirSync(path, { recursive: true });
  // Each case uses a fresh temporary database. Never run a dispatcher, daemon or CLI.
  function scenario() {
    const db = new Store();
    const models = createModelService();
    const stage = new MainStage(
      db,
      cfg,
      () => assert.fail("Live routing must stop before dispatch"),
      models,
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
      db,
      models,
      stage,
      seed,
      ask,
      subject,
      close() {
        stage.stop();
        models.stop();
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
  if (managementModel) {
    assert.equal(
      cfg.models.fast.provider,
      "openai-compatible",
      "Expected an endpoint fast provider",
    );
    assert.equal(
      cfg.models.fast.model,
      managementModel,
      "Configured fast model differs from the approved one",
    );
    check(
      "scope discovery and propose label, detach and local removal without executing them",
      async ({ models, stage, db, ask, subject, seed }) => {
        const infer = models.infer.bind(models);
        models.infer = (settings, input, signal) => {
          assert.equal(settings, cfg.models!.fast);
          assert.equal(input.kind, "turn", "Unexpected extra inference");
          assert(models.totals.calls < 4, "Management call limit reached");
          return infer(settings, input, signal);
        };
        try {
          const discovery = await ask(
            "I have a Claude session in ~/projects/sample. Can you use it?",
          );
          assert.deepEqual(discovery.plan.lookup, {
            cwd: project,
            adapter: "claude",
          });
          stage.save(discovery.x, {
            kind: "status",
            answer: "Stopped before discovery.",
          });
          console.log("Matched a scoped lookup");
          subject.title = "Parser review";
          seed();
          for (const [text, operation] of [
            [
              "Rename the Parser review conversation to Export checks",
              "rename",
            ],
            [
              "Detach the Parser review conversation from Aeolus and keep its history.",
              "detach",
            ],
            [
              "Delete the Parser review conversation from Aeolus only. Keep the native session.",
              "delete",
            ],
          ]) {
            const { plan, x } = await ask(text);
            assert.equal(plan.management?.target.id, subject.id);
            const change = plan.management!.change;
            assert.equal(change.operation, operation);
            if (change.operation === "rename")
              assert.equal(change.title, "Export checks");
            if (change.operation === "delete") assert(!change.includeNative);
            stage.save(x, {
              kind: "status",
              answer: "Stopped before execution.",
            });
            console.log("Matched", operation);
          }
          assert.equal(models.totals.calls, 4);
          assert.deepEqual(db.snapshot().subjects, [subject]);
          assert.equal(db.active().length, 0);
        } finally {
          console.log(managementModel, models.totals);
        }
      },
    );
    return;
  }
  if (followUps) {
    check(
      "session capabilities, corrections and explicit status",
      async ({ db, stage, ask, models, subject }) => {
        const { finish } = await import("../../src/modules/sessions/index.ts");
        const infer = models.infer.bind(models);
        models.infer = (settings, input, signal) => {
          assert.equal(settings, cfg.models!.fast);
          assert.equal(input.kind, "turn", "Unexpected compression call");
          assert(models.totals.calls < 4, "Follow-up call limit reached");
          return infer(settings, input, signal);
        };
        const accept = (text: string) =>
          db.get<Exchange>("exchanges", stage.accept(text).exchangeId);
        try {
          const pending = accept(
            "Investigate the missing export in ~/projects/sampple",
          );
          stage.save(pending, {
            kind: "clarify",
            clarify: "project",
            sources: [pending.id],
            answer: "Specify the directory.",
          });
          const capability = await ask(
            "I already have a Claude session in ~/projects/sample. Can you use that session?",
          );
          assert.deepEqual(capability.plan.lookup, {
            cwd: project,
            adapter: "claude",
          });
          stage.save(capability.x, {
            kind: "status",
            answer: "Lookup stopped at proposal.",
          });
          console.log(
            "Verified the project and architect without reading sessions.",
          );

          // A separate completed task has a full report but no short conclusion.
          subject.title = "Export review";
          db.create(subject);
          const review = accept("Review the model export in ~/projects/sample");
          const run = db.run(db.enqueue(subject, review.text).runId);
          stage.save(review, {
            kind: "dispatch",
            subject: subject.id,
            run: run.id,
            answer: "Dispatched",
          });
          run.notify = true;
          finish(
            db,
            run,
            "completed",
            "Please send the dimensions. ".repeat(16),
          );
          const correction =
            "Didn't we already export the model? Why ask for the dimensions again?";
          async function checkCorrection() {
            const { plan, x } = await ask(correction);
            assert.equal(plan.kind, "dispatch");
            assert.equal(plan.subject, subject.id);
            assert.deepEqual(plan.sources, [x.id]);
            return x;
          }
          // Reproduce a retry after an earlier client mistook the question for status.
          const earlier = await checkCorrection();
          stage.save(earlier, {
            kind: "status",
            answer: "Export review · completed",
          });
          const status = await ask(
            "What is the run status of the export review?",
          );
          assert.equal(status.plan.kind, "status");
          assert.equal(status.plan.answer, "Export review · completed");
          stage.save(status.x, status.plan);
          await checkCorrection();
          assert.equal(models.totals.calls, 4);
        } finally {
          console.log(cfg.models!.fast.model, models.totals);
        }
      },
    );
    return;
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
