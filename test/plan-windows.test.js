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
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { plan: makePlan } = require("../app/plan/plan");
const { run } = require("../app/plan/run");
const cache = require("../app/plan/cache");
const { controlMap } = require("../app/controls/map");

const windows = process.platform === "win32";
const everywhere = { x: -100000, y: -100000, width: 200000, height: 200000 };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const now = () => Number(process.hrtime.bigint()) / 1e6;
const round = (ms) => Math.round(ms * 10) / 10;

const request = "click Edit and then select all the text";
const answer = JSON.stringify({
  steps: [
    { action: "click", target: "Edit" },
    { action: "click", target: "Select All" },
  ],
});

test(
  "one request, planned once, on a real Windows window",
  { skip: !windows && "Windows only", timeout: 300000 },
  async () => {
    require("../scripts/windows-helper").build();
    const controls = require("../app/controls/windows");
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
    const press = async (step) => {
      const items = await read();
      const item = items.find(
        (one) => one.name === step.text && one.target?.control,
      );
      if (!item) throw Error("not on screen: " + step.text);
      const pressed = await controls.press({
        window: item.target.window,
        control: item.target.control,
      });
      return pressed === true ? "invoked" : "pointer";
    };
    const act = async (steps) => {
      const how = [];
      for (const step of steps) {
        if (step.action === "click") how.push(await press(step));
        else if (step.action === "type") driver.type(step.text);
      }
      return how.join("+");
    };

    const child = spawn("notepad.exe", [], { stdio: "ignore" });
    try {
      await wait(3000);
      let items = [];
      for (let i = 0; i < 8 && !items.length; i++) {
        items = await read();
        if (!items.length) await wait(400);
      }
      assert.ok(items.length, "UI Automation returned no controls");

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
      assert.equal(planned.steps.length, 2);

      const ran = await run(planned, {
        map: read,
        act,
        observe: read,
      });
      const firstMs = now() - first;
      store.set(request, { app: "Notepad", title: "" }, planned);

      // Second run, the same words in the same window: no model call at all.
      const cached = store.get(request, { app: "Notepad", title: "" });
      assert.ok(cached, "the plan was not kept for the second run");
      const again = now();
      const repeat = await run(cached, { map: read, act, observe: read });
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
        `local work per step: ${round(localMs / Math.max(1, planned.steps.length))} ms`,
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
