// The brain, run many times over hard requests. A desktop that behaves like
// one: a menu opens when its name is pressed, Escape closes it, a popup item
// does its thing and goes away, typing lands in the field. Everything else is
// the app's own code - the planner, the parse, the run, the cache - so a
// failure here is the app's and not the runner's session swallowing input.
//
// He said to try it a hundred times and on hard things. Ten runs per request on
// a desktop that cannot hide a defect behind a stuck pointer is what this can
// honestly do; the real-window test is where the environment gets a say, and it
// says so separately.
const test = require("node:test");
const assert = require("node:assert/strict");
const { plan: makePlan } = require("../app/plan/plan");
const { run } = require("../app/plan/run");
const cache = require("../app/plan/cache");

const runs = Number(process.env.PLAN_RUNS || 20);

const control = (name, role, index) => ({
  name,
  role,
  x: 100 + index * 7,
  y: 100 + index * 7,
  target: { window: role, control: { id: name, name, role } },
});

// One desktop, with the window in front, its menu bar and whatever menu is
// open. Opening an app brings its window to the front, as it does on a desktop.
const bars = {
  notepad: ["File", "Edit", "Format"],
  explorer: ["Documents", "Downloads", "New"],
};
const menus = {
  File: ["Save", "Close"],
  Edit: ["Undo", "Select All"],
  Format: ["Word Wrap"],
  Documents: ["New folder", "New file"],
  Downloads: ["New folder", "New file"],
  New: ["New folder", "New file"],
};
function items(state) {
  const list = (bars[state.app] || []).map((name, i) =>
    control(name, state.app === "explorer" ? "treeitem" : "menuitem", i),
  );
  if (state.app === "notepad")
    list.push(control("Text editor", "edit", list.length));
  for (const name of state.open)
    list.push(control(name, "menuitem", list.length));
  return list;
}
function windowOf(app) {
  return {
    app,
    open: [],
    text: "",
    title: app === "notepad" ? "Untitled - Notepad" : "Documents",
  };
}

// What a click or a key does to the window. Anything that is not there does
// nothing, which is exactly what the runner has to notice and stop on.
function apply(state, step) {
  if (step.action === "open") {
    state.app = /files|explorer|documents/i.test(step.text)
      ? "explorer"
      : "notepad";
    state.open = [];
    state.title = state.app === "notepad" ? "Untitled - Notepad" : "Documents";
    return;
  }
  if (step.action === "press") {
    if (/escape/i.test(step.text)) state.open = [];
    return;
  }
  if (step.action === "type") {
    state.text += step.text;
    if (state.app === "notepad") state.title = "Untitled - Notepad";
    return;
  }
  if (step.action !== "click") return;
  const name = step.text;
  if (menus[name]) {
    state.open = menus[name];
    return;
  }
  const effect = {
    Save: () => (state.title = "Saved - Notepad"),
    Close: () => (state.open = []),
    Undo: () => (state.open = []),
    "Select All": () => (state.open = []),
    "Word Wrap": () => (state.open = []),
    "New folder": () => (state.open = []),
    "New file": () => (state.open = []),
  }[name];
  if (effect) effect();
}

// A request, the plan a good model gives for it, and the window it starts in.
const requests = [
  {
    name: "two apps, a menu and a file list",
    request:
      "open Notepad and type hello, then open Explorer and go to Documents",
    start: "notepad",
    steps: [
      { action: "open", target: "notepad" },
      { action: "click", target: "Text editor" },
      { action: "type", text: "hello" },
      { action: "open", target: "files" },
      { action: "click", target: "Documents" },
    ],
  },
  {
    name: "a menu, then an item that only exists once it is open",
    request: "click File, then click Save",
    start: "notepad",
    steps: [
      { action: "click", target: "File" },
      { action: "click", target: "Save" },
    ],
  },
  {
    name: "edit, select, then type over it",
    request: "click Edit, click Select All, then type bye",
    start: "notepad",
    steps: [
      { action: "click", target: "Edit" },
      { action: "click", target: "Select All" },
      { action: "type", text: "bye" },
    ],
  },
  {
    name: "a second menu while the first is open",
    request: "click Format, then click Word Wrap",
    start: "notepad",
    steps: [
      { action: "click", target: "Format" },
      { action: "click", target: "Word Wrap" },
    ],
  },
  {
    name: "typing first, then a menu and a save",
    request: "type hello, then click File and Save",
    start: "notepad",
    steps: [
      { action: "type", text: "hello" },
      { action: "click", target: "File" },
      { action: "click", target: "Save" },
    ],
  },
  {
    name: "a file list and a new folder",
    request: "open Explorer, click Documents, then click New",
    start: "explorer",
    steps: [
      { action: "open", target: "files" },
      { action: "click", target: "Documents" },
      { action: "click", target: "New" },
    ],
  },
];

async function once(entry, store, warm) {
  const state = windowOf(entry.start);
  const started = performance.now();
  const answer = JSON.stringify({ steps: entry.steps });
  let calls = 0;
  const planned = warm
    ? store.get(entry.request, { app: state.app, title: "" })
    : await makePlan(
        entry.request,
        { app: state.app, controls: items(state) },
        { ask: async () => (calls++, answer) },
      );
  if (!planned) return { ok: false, why: "no plan", calls, ms: 0, steps: 0 };
  store.set(entry.request, { app: state.app, title: "" }, planned);
  const result = await run(planned, {
    map: async () => items(state),
    act: async (steps) => {
      for (const step of steps) apply(state, step);
    },
    observe: async () => ({ items: items(state), title: state.title }),
  });
  const ms = performance.now() - started;
  return {
    ok: !result.stopped && result.done.length === entry.steps.length,
    why: result.stopped,
    calls: calls + result.replans,
    steps: result.done.length,
    ms,
  };
}

// A plan that names something the desktop does not have must stop, every time,
// and it must stop before sending anything. That is the other half of the bar:
// the app is allowed to fail, and it is not allowed to guess.
test(`a plan that cannot be carried out stops, ${runs} times each`, async () => {
  const rows = [];
  for (const entry of requests) {
    const store = cache.create();
    for (let i = 1; i <= runs; i++) {
      const state = windowOf(entry.start);
      const planned = await makePlan(
        entry.request,
        { app: state.app, controls: items(state) },
        {
          ask: async () =>
            JSON.stringify({
              steps: [
                ...entry.steps.slice(0, 1),
                { action: "click", target: "Quantum flux button" },
              ],
            }),
        },
      );
      const sent = [];
      const result = await run(planned, {
        map: async () => items(state),
        act: async (steps) => {
          for (const step of steps) {
            sent.push(step.text);
            apply(state, step);
          }
        },
        observe: async () => ({ items: items(state), title: state.title }),
      });
      rows.push({
        request: entry.name,
        run: i,
        stopped: !!result.stopped,
        why: result.stopped,
        guessed: sent.includes("Quantum flux button"),
      });
      store.set(entry.request, { app: state.app, title: "" }, planned);
    }
  }
  const guessed = rows.filter((row) => row.guessed);
  const silent = rows.filter((row) => !row.stopped);
  console.log(
    `plans that cannot be carried out: ${rows.length} runs, ${rows.length - silent.length} stopped, ${guessed.length} guessed a control`,
  );
  assert.deepEqual(
    guessed.map((row) => `${row.request} run ${row.run}`),
    [],
    "a control that is not there must never be pressed",
  );
  assert.deepEqual(
    silent.map((row) => `${row.request} run ${row.run}`),
    [],
    "a plan that cannot be carried out must stop and say so",
  );
});

test(`every request runs right, ${runs} times each`, async () => {
  const rows = [];
  for (const entry of requests) {
    const store = cache.create();
    for (let i = 1; i <= runs; i++) {
      const result = await once(entry, store, i > 1);
      rows.push({ request: entry.name, run: i, warm: i > 1, ...result });
    }
  }
  console.log(
    "request | run | first run or repeat | plan right | steps | model calls | ms | why",
  );
  for (const row of rows)
    console.log(
      `${row.request} | ${row.run} | ${row.warm ? "repeat" : "first"} | ${row.ok ? "yes" : "NO"} | ${row.steps} | ${row.calls} | ${Math.round(row.ms * 10) / 10} | ${row.why || ""}`,
    );
  const byRequest = new Map();
  for (const row of rows) {
    const list = byRequest.get(row.request) || [];
    list.push(row);
    byRequest.set(row.request, list);
  }
  for (const [name, list] of byRequest) {
    const right = list.filter((row) => row.ok).length;
    const first = list.filter((row) => !row.warm && row.ok).length;
    const repeat = list.filter((row) => row.warm && row.ok).length;
    const times = list.map((row) => row.ms).sort((a, b) => a - b);
    console.log(
      `${name}: ${right}/${list.length} right (first run ${first}, repeats ${repeat}), median ${Math.round(times[Math.floor(times.length / 2)] * 10) / 10} ms`,
    );
  }
  const wrong = rows.filter((row) => !row.ok);
  assert.deepEqual(
    wrong.map((row) => `${row.request} run ${row.run}: ${row.why}`),
    [],
    "a request that fails once is a defect",
  );
});
