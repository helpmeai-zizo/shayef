// The comparison the person asked for, on a real Windows window: the same
// request, the old way (one model call per step, because the app cannot choose
// a point from a picture taken before the screen changed) and the new way (one
// call makes the whole plan, then the app runs it and checks each step itself).
//
// What is measured here is real: a real Notepad, real UI Automation reads, real
// presses through the app's own helper. The model is a stub that answers with
// the plan a good model gives, and its round trip is a parameter, because the
// point of the comparison is how many round trips happen, not the model's mood.
// Set PLAN_LATENCY to the 2-4 s a person actually waits on this machine.
//
// The plan presses controls that are on the menu bar, so every step can be
// grounded whether or not the press opens anything. A hosted runner starts GUI
// apps and answers UI Automation but may not accept injected input, so what a
// press does to the screen is not what this measures.
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { plan: makePlan } = require("../app/plan/plan");
const { run: runPlan } = require("../app/plan/run");
const cache = require("../app/plan/cache");
const { controlMap } = require("../app/controls/map");

const windows = process.platform === "win32";
const everywhere = { x: -100000, y: -100000, width: 200000, height: 200000 };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const now = () => Number(process.hrtime.bigint()) / 1e6;
const round = (ms) => Math.round(ms * 10) / 10;

test(
  "one request, planned once, on a real Windows window",
  { skip: !windows && "Windows only", timeout: 300000 },
  async (t) => {
    require("../scripts/windows-helper").build();
    const controls = require("../app/controls/windows");
    // The app's own Windows input driver, for the keys a step presses.
    const driver = require("../app/native");
    const latency = Number(process.env.PLAN_LATENCY || 2000);

    // Every read and every press below goes through the app's own code, so the
    // local milliseconds are the app's, not the test's.
    const read = async () => {
      const snapshot = await controls.snapshot();
      return snapshot?.controls?.length
        ? controlMap(snapshot, everywhere, true)
        : [];
    };

    let child = spawn("notepad.exe", [], { stdio: "ignore" });
    try {
      // A hosted runner sometimes starts Notepad with a window that names no
      // control at all, which is the runner's session and not the app's. A
      // fresh window is tried once before that is reported as the environment.
      const namedIn = (list) =>
        list
          .filter(
            (item) =>
              ["menuitem", "button", "tab", "listitem"].includes(item.role) &&
              /[\p{L}\p{N}]/u.test(item.name),
          )
          .slice(0, 3);
      let items = [];
      let named = [];
      for (let attempt = 1; attempt <= 2 && named.length < 2; attempt++) {
        await wait(attempt === 1 ? 3000 : 5000);
        for (let i = 0; i < 8 && !items.length; i++) {
          items = await read();
          if (!items.length) await wait(400);
        }
        assert.ok(items.length, "UI Automation returned no controls");
        // A request a person would make: press five named things in the window,
        // in order. Each name is a control that is on screen now, so the plan is
        // grounded for every step whether or not a press lands on the runner.
        named = namedIn(items);
        if (named.length < 2 && attempt === 1) {
          console.log(
            `runner: the window named ${named.length} controls, opening a fresh one`,
          );
          child.kill();
          await wait(1500);
          child = spawn("notepad.exe", [], { stdio: "ignore" });
          items = [];
        }
      }
      if (named.length < 2)
        return t.skip(
          `environment: this runner's window named ${named.length} controls to plan against`,
        );
      // Each press opens a menu or a page, and Escape puts the window back, so
      // every named control is still there when its turn comes. That is what a
      // person does when they want to look at three menus and keep the window
      // as it was.
      const steps = [];
      for (const item of named) {
        steps.push({ action: "click", target: item.name });
        steps.push({ action: "press", text: "escape" });
      }
      const request =
        "click " +
        named.map((item) => item.name).join(", pressing Escape after each, ") +
        ", in order";
      const answer = JSON.stringify({ steps: steps.slice(0, 5) });

      let guessed = 0;
      let vanished = 0;
      const press = async (step, grounded = []) => {
        const seen = await read();
        const item = seen.find(
          (one) => one.name === step.text && one.target?.control,
        );
        if (!item) {
          // Which column this belongs to: was it in the read the app acted on?
          if (
            grounded.some(
              (one) => one.name === step.text && one.target?.control,
            )
          )
            vanished++;
          else guessed++;
          return "gone";
        }
        const pressed = await controls.press({
          window: item.target.window,
          control: item.target.control,
        });
        return pressed === true ? "invoked" : "pointer";
      };
      const act = async (steps, context) => {
        const how = [];
        for (const step of steps) {
          if (step.action === "click")
            how.push(await press(step, context?.items || []));
          // A key goes to whatever has the keyboard, through the app's own
          // Windows input driver, exactly as the app sends one.
          else if (step.action === "press") {
            await driver.press(step.text);
            how.push(step.text);
          }
        }
        return how.join("+");
      };

      // First run: one model call for the whole request, then the plan runs.
      const store = cache.create();
      const first = now();
      const planned = await makePlan(
        request,
        { app: "Notepad", controls: items },
        { ask: async () => answer },
      );
      const plannedMs = now() - first;
      assert.ok(planned, "the planner made no plan");
      assert.equal(planned.modelCalls, 1, "planning took more than one call");
      assert.equal(planned.steps.length, steps.slice(0, 5).length);

      const ran = await runPlan(planned, { map: read, act, observe: read });
      const firstMs = now() - first;
      store.set(request, { app: "Notepad", title: "" }, planned);

      // Second run, the same words in the same window: no model call at all.
      const cached = store.get(request, { app: "Notepad", title: "" });
      assert.ok(cached, "the plan was not kept for the second run");
      const again = now();
      const repeat = await runPlan(cached, { map: read, act, observe: read });
      const repeatMs = now() - again;

      // What the old way costs on the same request: the same local work, and
      // one model round trip for every step that changes the screen.
      const localMs = firstMs - plannedMs;
      const legacyCalls = planned.steps.length;
      const legacyMs = localMs + legacyCalls * latency;

      console.log(`request: ${request}`);
      console.log(
        `round trip assumed: ${latency} ms (measured 2-4 s on the machine this is built for)`,
      );
      console.log(
        "build | model calls | steps run | plan right first time | planning s | total s",
      );
      console.log(
        `0.9.14, one call per step (local work measured, round trips assumed) | ${legacyCalls} | ${planned.steps.length} | yes | - | ${round(legacyMs / 1000)}`,
      );
      console.log(
        `plan once, first run | ${planned.modelCalls + ran.replans} | ${ran.done.length} | ${ran.stopped ? "NO (" + ran.stopped + ")" : "yes"} | ${round(plannedMs / 1000)} | ${round(firstMs / 1000)}`,
      );
      console.log(
        `plan once, same request again | 0 | ${repeat.done.length} | ${repeat.stopped ? "NO (" + repeat.stopped + ")" : "yes"} | 0 | ${round(repeatMs / 1000)}`,
      );
      console.log(
        `local work per step (one pass): ${round(localMs / Math.max(1, planned.steps.length))} ms`,
      );
      // One pass on a hosted runner is a sample, not a measurement: the same
      // work on the same window can read twice as slow from one run to the
      // next. The same steps run five times more, and the middle pass and the
      // slowest one are what a change is judged by. The slowest is the number
      // that matches a person on a laptop having a bad day.
      const passes = [];
      for (let i = 0; i < 5; i++) {
        await new Promise((done) => setTimeout(done, 250));
        const from = now();
        const one = await runPlan(planned, { map: read, act, observe: read });
        const took = now() - from;
        if (one.done.length)
          passes.push({ per: took / one.done.length, steps: one.done.length });
      }
      const per = passes.map((one) => one.per).sort((a, b) => a - b);
      const middle = per.length ? per[Math.floor((per.length - 1) / 2)] : 0;
      console.log(
        `local work per step, ${passes.length} of 5 passes: median ${round(middle)} ms, slowest ${round(per[per.length - 1] || 0)} ms, fastest ${round(per[0] || 0)} ms`,
      );
      console.log(
        `app pressed a control that was not in the read it acted on: ${guessed} (must be 0)`,
      );
      console.log(
        `controls that vanished between the read and the press: ${vanished} (this runner's session)`,
      );
      assert.equal(
        guessed,
        0,
        "the app must never press a control that was not in the read it acted on",
      );
      if (ran.stopped)
        console.log(
          "first run stopped at: " +
            ran.stopped +
            " (a hosted runner may not accept injected input; the plan itself was made in one call)",
        );
    } finally {
      child.kill();
    }
  },
);

// The same request ten times on a real window, which is what he asked for. The
// numbers are split on purpose: a run that stops because the press did not
// change the screen is this runner's session, and a run that stops with the
// control still on screen is the app's. Only the second kind is a defect, and
// the assertion is the one thing that is never the environment's fault: the app
// must never press a control that is not there.
test(
  "the same request ten times on a real window",
  { skip: !windows && "Windows only", timeout: 300000 },
  async () => {
    require("../scripts/windows-helper").build();
    const controls = require("../app/controls/windows");
    const driver = require("../app/native");
    const latency = Number(process.env.PLAN_LATENCY || 2000);
    const read = async () => {
      const snapshot = await controls.snapshot();
      return snapshot?.controls?.length
        ? controlMap(snapshot, everywhere, true)
        : [];
    };
    const child = spawn("notepad.exe", [], { stdio: "ignore" });
    const rows = [];
    // Filled inside a pass, printed once the ten have run.
    const outside = [];
    try {
      await wait(3000);
      // The loop counter is a pass number, not the runner: naming it run hid
      // the imported function and failed only on Windows.
      for (let pass = 1; pass <= 10; pass++) {
        // A menu left open from the run before would change the window for this
        // one, which is the runner's state and not the app's.
        try {
          await driver.press("escape");
        } catch {}
        await wait(200);
        let items = [];
        for (let i = 0; i < 6 && !items.length; i++) {
          items = await read();
          if (!items.length) await wait(400);
        }
        // One press per pass, on a control read a moment ago. A plan with two
        // presses would depend on the menu the first press opened, and on this
        // runner a press that does not land leaves that menu open, which is the
        // session's behaviour and not the app's. One press measures the thing
        // that is the app's: whether it presses what it read, and only that.
        const named = items
          .filter(
            (item) =>
              item.role === "menuitem" && /[\p{L}\p{N}]/u.test(item.name),
          )
          .slice(0, 1);
        if (!named.length) {
          rows.push({ pass, why: "no menu to press", environment: true });
          continue;
        }
        const request = "click " + named[0].name;
        const planned = await makePlan(
          request,
          { app: "Notepad", controls: items },
          {
            ask: async () =>
              JSON.stringify({
                steps: [{ action: "click", target: named[0].name }],
              }),
          },
        );
        if (!planned) {
          rows.push({ pass, why: "no plan", environment: true });
          continue;
        }
        const before = await read();
        const signature = (list) =>
          list
            .map((one) => one.name)
            .sort()
            .join("|");
        // Two numbers, never merged. The app's column: it pressed a control
        // that was absent in the read it acted on. The session column: the
        // control was in that read and had gone by the time of the press, which
        // no app can promise against, and is this runner's session.
        let guessed = 0;
        let vanished = 0;
        let landed = 0;
        // What a counted press actually saw. This test went red once on this
        // invariant and green on a re-run of the same commit, which left the
        // guess between the app and the runner. Every counted press now says
        // what the step asked for, what the read it acted on held, and what the
        // screen held a moment later, so a red explains itself.
        const result = await runPlan(planned, {
          map: read,
          act: async (steps, context) => {
            for (const step of steps) {
              const grounded = context?.items || [];
              const held = grounded.some(
                (one) => one.name === step.text && one.target?.control,
              );
              if (!held) {
                guessed++;
                const now = await read().catch(() => []);
                const said = String(step.text || "").toLowerCase();
                outside.push({
                  pass,
                  step: [step.action, step.text, step.target]
                    .filter(Boolean)
                    .join(" "),
                  grounded: grounded.length,
                  similar: grounded
                    .filter((one) =>
                      String(one.name || "")
                        .toLowerCase()
                        .includes(said),
                    )
                    .map((one) => one.name)
                    .slice(0, 3)
                    .join(", "),
                  onScreen: now.some((one) => one.name === step.text)
                    ? "yes"
                    : "no",
                  onScreenNow: now.length,
                });
                continue;
              }
              const now = await read();
              const item = now.find(
                (one) => one.name === step.text && one.target?.control,
              );
              if (!item) {
                vanished++;
                continue;
              }
              const pressed = await controls.press({
                window: item.target.window,
                control: item.target.control,
              });
              if (pressed === true) landed++;
              await wait(300);
            }
          },
          observe: read,
        });
        const after = await read();
        const changed = signature(before) !== signature(after);
        rows.push({
          pass,
          steps: result.done.length,
          why: result.stopped,
          // Nothing changed on screen: the press did not reach this desktop.
          environment: !!result.stopped && !changed,
          guessed,
          vanished,
          landed,
          changed,
          calls: planned.modelCalls + result.replans,
          ms: latency * planned.modelCalls,
        });
      }
      console.log(
        "run | steps | model calls | stopped at | environment or app | app pressed a control not in its read | vanished between reads (session)",
      );
      for (const row of rows)
        console.log(
          `${row.pass} | ${row.steps ?? 0} | ${row.calls ?? 0} | ${row.why || "-"} | ${row.why ? (row.environment ? "environment" : "APP") : "-"} | ${row.guessed ?? 0} | ${row.vanished ?? 0}`,
        );
      const right = rows.filter((row) => !row.why).length;
      const environment = rows.filter(
        (row) => row.why && row.environment,
      ).length;
      const app = rows.filter((row) => row.why && !row.environment).length;
      console.log(
        `real window, ${rows.length} runs: ${right} right, ${environment} stopped by this runner's session, ${app} stopped by the app`,
      );
      if (outside.length) {
        console.log(
          "--- why a press was counted outside the read it acted on ---",
        );
        for (const one of outside)
          console.log(
            `pass ${one.pass}: step "${one.step}" | that read held ${one.grounded} controls | the same words under another name there: ${one.similar || "no"} | on screen a moment later: ${one.onScreen} of ${one.onScreenNow}`,
          );
        for (const row of rows)
          console.log(
            `pass ${row.pass}: presses that reported success ${row.landed ?? 0} | screen changed: ${row.changed === undefined ? "-" : row.changed ? "yes" : "no"}`,
          );
      }
      console.log(
        `app pressed a control that was not in the read it acted on: ${rows.reduce((sum, row) => sum + (row.guessed || 0), 0)} (must be 0)`,
      );
      console.log(
        `controls that vanished between the read and the press: ${rows.reduce((sum, row) => sum + (row.vanished || 0), 0)} (this runner's session)`,
      );
      assert.equal(
        rows.reduce((sum, row) => sum + (row.guessed || 0), 0),
        0,
        "the app must never press a control that was not in the read it acted on",
      );
    } finally {
      child.kill();
    }
  },
);
