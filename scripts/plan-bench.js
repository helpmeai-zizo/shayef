// Before and after on the same request: how many times the model is asked, how
// long the planning takes, and whether the plan was right the first time.
//
// The model is a stub that answers with the plan a good model would give, and
// its round trip is a parameter, because the point of the comparison is the
// number of round trips, not the model's mood. Set it to the 2-4 s measured on
// the machine this is built for to read the table as seconds a person feels.
const { parse } = require("../app/plan/parse");
const { plan: makePlan } = require("../app/plan/plan");
const { run } = require("../app/plan/run");
const cache = require("../app/plan/cache");

// Two windows, the way UI Automation reports them.
function window(app, rows) {
  return {
    app,
    items: rows.map(([name, role], index) => ({
      name,
      role,
      x: 100 + index * 10,
      y: 100 + index * 10,
      target: { window: app, control: { id: String(index), name, role } },
    })),
  };
}

const notepad = window("Notepad", [
  ["File", "menuitem"],
  ["Edit", "menuitem"],
  ["Document", "edit"],
  ["Close", "button"],
]);
const explorer = window("File Explorer", [
  ["Documents", "treeitem"],
  ["Downloads", "treeitem"],
  ["New", "button"],
]);

// The request, and the plan a good model gives for it on the screen above.
const request =
  "open Notepad and type hello, then open Explorer and go to Documents";
const answer = {
  steps: [
    { action: "open", target: "notepad" },
    { action: "click", target: "Document" },
    { action: "type", text: "hello" },
    { action: "open", target: "files" },
    { action: "click", target: "Documents" },
  ],
};

// What 0.9.14 does: the app cannot choose the next point from a picture taken
// before a step changed the screen, so every step that changes it is another
// model call.
const mutating = (step) => !["wait", "move", "label"].includes(step.action);

async function legacy({ latency = 2000 } = {}) {
  const steps = answer.steps;
  const calls = steps.filter(mutating).length;
  return {
    calls,
    ms: calls * latency,
    steps: steps.length,
    correct: true,
    replans: 0,
  };
}

async function planOnce({
  latency = 2000,
  warm = false,
  store = cache.create(),
} = {}) {
  const started = process.hrtime.bigint();
  let cached = warm ? store.get(request, notepad) : null;
  let plan = cached;
  let calls = 0;
  if (!plan) {
    plan = await makePlan(
      request,
      { app: notepad.app, controls: [] },
      {
        ask: async () => JSON.stringify(answer),
      },
    );
    calls++;
    if (!plan) return { calls, ms: 0, steps: 0, correct: false, replans: 0 };
    store.set(request, notepad, plan);
  }
  const screens = [notepad, notepad, notepad, explorer, explorer];
  let at = 0;
  const result = await run(plan, {
    map: async () => screens[Math.min(at, screens.length - 1)].items,
    act: async () => {
      at++;
    },
    observe: async () => screens[Math.min(at, screens.length - 1)],
  });
  const local = Number(process.hrtime.bigint() - started) / 1e6;
  return {
    calls: calls + result.replans,
    ms: calls * latency + local,
    steps: result.done.length,
    correct: !result.stopped && result.done.length === answer.steps.length,
    replans: result.replans,
    stopped: result.stopped,
    local,
  };
}

async function main() {
  const latency = Number(process.env.PLAN_LATENCY || 2000);
  const before = await legacy({ latency });
  const first = await planOnce({ latency });
  const store = cache.create();
  await planOnce({ latency, store });
  const repeat = await planOnce({ latency, store, warm: true });
  const rows = [
    [
      "0.9.14 (one call per step)",
      before.calls,
      before.steps,
      before.correct,
      before.ms,
    ],
    ["plan once, first run", first.calls, first.steps, first.correct, first.ms],
    [
      "plan once, same request again",
      repeat.calls,
      repeat.steps,
      repeat.correct,
      repeat.ms,
    ],
  ];
  console.log(`request: ${request}`);
  console.log(
    `round trip assumed: ${latency} ms (the measured 2-4 s on his machine)`,
  );
  console.log(
    "build | model calls | steps run | plan right first time | seconds",
  );
  for (const [name, calls, steps, correct, ms] of rows)
    console.log(
      `${name} | ${calls} | ${steps} | ${correct ? "yes" : "NO"} | ${(ms / 1000).toFixed(1)}`,
    );
  if (!first.correct) console.log("first run stopped at: " + first.stopped);
}

if (require.main === module) main();

module.exports = { answer, explorer, legacy, notepad, planOnce, request };
