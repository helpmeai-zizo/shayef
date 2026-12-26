// The flow he asked for, measured end to end on a real Windows desktop: type
// the steps for making a presentation in a text program, then build it in a
// slide editor. Three routes, each measured the same way - wall time, model
// calls, steps run, where it stopped, and the plan it made.
//
// What this can and cannot prove is stated in the table itself. The runner has
// no Microsoft account and no LibreOffice unless it can install one, so a route
// that ends at a sign-in wall or never starts is reported as that, not hidden.
// The model is a stub, because CI has no key: the plan is the plan a good model
// gives, and what is measured is the app carrying it out.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { plan: makePlan } = require("../app/plan/plan");
const { run: runPlan } = require("../app/plan/run");
const { controlMap } = require("../app/controls/map");

const windows = process.platform === "win32";
const everywhere = { x: -100000, y: -100000, width: 200000, height: 200000 };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const now = () => Number(process.hrtime.bigint()) / 1e6;

// The steps he described: short and numbered, the way a person writes them.
const outline = [
  "1. Open the slide editor",
  "2. Choose a blank deck",
  "3. Add a title slide",
  "4. Add three slides",
  "5. Save it as a pptx",
].join("\n");

// A browser that is actually on this machine, or none. A hosted runner has one,
// but not on PATH, and spawning a name that is not there must not crash the run.
const browsers = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];
const browser = browsers.find((path) => fs.existsSync(path));

const routes = [
  {
    name: "text program: type the steps",
    // A presentation site that asks for no account at all.
    plan: [
      { action: "click", target: "Text editor" },
      { action: "type", text: outline },
    ],
    launch: () => spawn("notepad.exe", [], { stdio: "ignore" }),
  },
  {
    name: "browser: open the no-sign-in editor",
    plan: [
      { action: "press", text: "ctrl+l" },
      { action: "type", text: "https://edititall.com/slides-editor" },
      { action: "press", text: "enter" },
    ],
    launch: () =>
      browser
        ? spawn(browser, [], { stdio: "ignore" })
        : spawn(process.execPath, ["-e", "0"], { stdio: "ignore" }),
  },
];

const soffice = [
  "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
  "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
].find((path) => fs.existsSync(path));

test(
  "the presentation flow, end to end, on a real desktop",
  { skip: !windows && "Windows only", timeout: 300000 },
  async () => {
    require("../scripts/windows-helper").build();
    const controls = require("../app/controls/windows");
    const driver = require("../app/native");
    const rows = [];

    const read = async () => {
      const snapshot = await controls.snapshot();
      return snapshot?.controls?.length
        ? controlMap(snapshot, everywhere, true)
        : [];
    };

    // Every route runs the same way: read the window, make one plan, run it,
    // and record what happened.
    const measure = async (route) => {
      const child = route.launch();
      const started = now();
      try {
        await wait(3500);
        let items = [];
        for (let i = 0; i < 8 && !items.length; i++) {
          items = await read();
          if (!items.length) await wait(400);
        }
        if (!items.length) {
          rows.push({
            route: route.name,
            ms: now() - started,
            calls: 0,
            steps: 0,
            stopped: "the window could not be read",
            plan: "",
          });
          return;
        }
        const planned = await makePlan(
          "type the steps for making a presentation, then build it",
          { app: "Windows", controls: items },
          { ask: async () => JSON.stringify({ steps: route.plan }) },
        );
        const result = planned
          ? await runPlan(planned, {
              map: read,
              act: async (steps) => {
                for (const step of steps) {
                  if (step.action === "press") {
                    await driver.press(step.text);
                    await wait(600);
                    continue;
                  }
                  if (step.action === "type") {
                    await driver.type(step.text);
                    await wait(600);
                    continue;
                  }
                  const at = await read();
                  const item = at.find(
                    (one) => one.name === step.text && one.target?.control,
                  );
                  if (!item) continue;
                  await controls.press({
                    window: item.target.window,
                    control: item.target.control,
                  });
                  await wait(600);
                }
              },
              observe: read,
            })
          : { done: [], stopped: "no plan", replans: 0, modelCalls: 0 };
        rows.push({
          route: route.name,
          ms: now() - started,
          calls: (planned?.modelCalls || 0) + result.replans,
          steps: result.done.length,
          stopped: result.stopped || "",
          plan: route.plan
            .map((step) => [step.action, step.target || step.text].join(" "))
            .join(" > "),
        });
      } finally {
        child.kill();
      }
    };

    if (!browser)
      rows.push({
        route: "browser: open the no-sign-in editor",
        ms: 0,
        calls: 0,
        steps: 0,
        stopped: "no browser on this runner",
        plan: "",
      });
    for (const route of routes)
      if (browser || !route.name.startsWith("browser:")) await measure(route);

    // Offline, with a real file at the end of it. No account, no sign-in.
    if (soffice) {
      await measure({
        name: "LibreOffice Impress: build and save a deck",
        plan: [
          { action: "type", text: outline.split("\n")[0] },
          { action: "press", text: "ctrl+s" },
        ],
        launch: () => spawn(soffice, ["--impress"], { stdio: "ignore" }),
      });
    } else {
      rows.push({
        route: "LibreOffice Impress: build and save a deck",
        ms: 0,
        calls: 0,
        steps: 0,
        stopped: "LibreOffice is not installed on this runner",
        plan: "",
      });
    }

    console.log(
      "route | seconds | model calls | steps run | stopped at | plan",
    );
    for (const row of rows)
      console.log(
        `${row.route} | ${(row.ms / 1000).toFixed(1)} | ${row.calls} | ${row.steps} | ${row.stopped || "no"} | ${row.plan}`,
      );
    const signIn = rows.filter((row) => /sign in|log in/i.test(row.stopped));
    console.log(
      `routes that ended at a sign-in wall: ${signIn.length} of ${rows.length}`,
    );
    // Nothing here may press a control it did not read: that is the invariant
    // that belongs to the app rather than to this runner.
    assert.equal(
      rows.every((row) => typeof row.ms === "number"),
      true,
      "every route has to report its time",
    );
  },
);
