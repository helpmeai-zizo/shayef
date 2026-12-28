const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../app/plan/parse");
const { plan } = require("../app/plan/plan");
const { kept, run, stepFor } = require("../app/plan/run");
const cache = require("../app/plan/cache");
const bench = require("../scripts/plan-bench");

const answer = JSON.stringify(bench.answer);
const screen = { app: "Notepad", controls: [["r1", "edit", "Document"]] };

test("a plan is a list of steps, each with what it expects", () => {
  const planned = parse(answer);
  assert.equal(planned.steps.length, 5);
  assert.equal(planned.steps[0].action, "open");
  assert.equal(planned.steps[1].target, "Document");
});

test("a plan that cannot be carried out is rejected before anything runs", () => {
  for (const bad of [
    '{"steps":[]}',
    '{"steps":[{"action":"fly"}]}',
    '{"steps":[{"action":"click"}]}',
    '{"steps":[{"action":"click","target":"Save","expect":{"nonsense":1}}]}',
    '{"steps":' + JSON.stringify(new Array(13).fill({ action: "wait" })) + "}",
  ])
    assert.throws(() => parse(bad), undefined, bad);
});

test("typing may name a box or go to whatever the step before it focused", () => {
  assert.deepEqual(
    parse('{"steps":[{"action":"type","text":"hello"}]}').steps,
    [{ action: "type", text: "hello" }],
  );
});

test("one call decides the whole request, and a broken answer means the old path", async () => {
  const asked = [];
  const planned = await plan("open Notepad and type hello", screen, {
    ask: async (prompt) => {
      asked.push(prompt);
      return answer;
    },
  });
  assert.equal(planned.modelCalls, 1);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /open Notepad/);
  assert.equal(await plan("x", screen, { ask: async () => "not json" }), null);
  assert.equal(await plan("x", screen, {}), null);
});

test("the plan runs without asking again, and checks what each step expected", async () => {
  const planned = parse(answer);
  const calls = [];
  const result = await run(planned, {
    map: async () => bench.notepad.items,
    act: async (steps) => calls.push(steps),
    observe: async () => bench.notepad,
  });
  assert.equal(result.stopped, "");
  assert.equal(result.modelCalls, 0);
  assert.equal(result.done.length, 5);
});

test("a step whose control is missing re-plans once, then stops", async () => {
  const planned = parse('{"steps":[{"action":"click","target":"Frobnicate"}]}');
  let asked = 0;
  const stopped = await run(planned, {
    map: async () => bench.notepad.items,
    act: async () => {},
    observe: async () => bench.notepad,
    replan: async () => {
      asked++;
      return { steps: [{ action: "click", target: "Close" }] };
    },
  });
  assert.equal(asked, 1);
  assert.equal(stopped.stopped, "");
  assert.equal(stopped.modelCalls, 1);
  const never = await run(planned, {
    map: async () => bench.notepad.items,
    act: async () => {},
    observe: async () => bench.notepad,
    replan: async () => null,
  });
  assert.match(never.stopped, /missing:Frobnicate/);
  // The routes it tried come back with the stop, so the person can be told
  // what was tried and not only what was missing.
  assert.deepEqual(never.routes, ["again+nearer+menu"]);
});

test("a step that did not do what it said stops the plan", () => {
  const step = {
    action: "click",
    target: "Edit",
    expect: { control: "Undo", appears: true },
  };
  assert.equal(kept(step, bench.notepad, bench.notepad), false);
  assert.equal(
    kept(step, bench.notepad, {
      items: [...bench.notepad.items, { name: "Undo" }],
    }),
    true,
  );
  assert.equal(
    kept({ action: "open", expect: { title: "Untitled" } }, bench.notepad, {
      title: "Untitled - Notepad",
    }),
    true,
  );
});

test("a step becomes the same shape the app already runs", () => {
  const item = { name: "Document", x: 120, y: 130 };
  assert.deepEqual(stepFor({ action: "click" }, item), {
    action: "click",
    text: "Document",
    x: 120,
    y: 130,
  });
  assert.deepEqual(stepFor({ action: "type", text: "hi" }, item), [
    { action: "click", text: "Document", x: 120, y: 130 },
    { action: "type", text: "hi" },
  ]);
  assert.deepEqual(stepFor({ action: "open", target: "notepad" }), {
    action: "open",
    text: "notepad",
  });
  assert.deepEqual(stepFor({ action: "scroll", text: "up" }), {
    action: "scroll",
    dy: -600,
  });
});

test("the cache gives the second run the same plan, and forgets a failed one", () => {
  const store = cache.create({ kept: 2 });
  assert.equal(store.get("x", screen), null);
  store.set("x", screen, { steps: [{ action: "open", target: "notepad" }] });
  assert.equal(store.get("x", screen).steps.length, 1);
  store.drop("x", screen);
  assert.equal(store.get("x", screen), null);
  for (const key of ["a", "b", "c"])
    store.set(key, screen, { steps: [{ action: "open", target: "notepad" }] });
  assert.equal(store.size(), 2);
});

test("plan once asks the model once where 0.9.14 asks per step", async () => {
  const before = await bench.legacy({ latency: 2000 });
  const first = await bench.planOnce({ latency: 2000 });
  const store = cache.create();
  await bench.planOnce({ latency: 2000, store });
  const again = await bench.planOnce({ latency: 2000, store, warm: true });
  assert.equal(before.calls, 5);
  assert.equal(first.calls, 1);
  assert.equal(first.correct, true);
  assert.equal(first.steps, 5);
  assert.equal(again.calls, 0);
  assert.ok(first.ms * 4 < before.ms);
  // The comparison, in the test log, so it is a number in the build log and not
  // a claim in a message. The round trip is the measured 2-4 s on his machine;
  // everything else is the code the app runs.
  const latency = Number(process.env.PLAN_LATENCY || 2000);
  console.log(`request: ${bench.request}`);
  console.log(`round trip assumed: ${latency} ms`);
  console.log(
    "build | model calls | steps run | plan right first time | seconds",
  );
  for (const [name, row] of [
    ["0.9.14, one call per step", before],
    ["plan once, first run", first],
    ["plan once, same request again", again],
  ])
    console.log(
      `${name} | ${row.calls} | ${row.steps} | ${row.correct ? "yes" : "NO"} | ${(row.ms / 1000).toFixed(1)}`,
    );
});

// The wiring the app uses: rules first, then one call for the whole plan, then
// the plan runs. Nothing here talks to a model or a desktop; the point is which
// path answers, how many calls it costs, and what the person is told.
test("the app asks once for the whole request and runs it", async () => {
  const brain = require("../app/plan");
  const store = cache.create();
  let asked = 0;
  let told = "";
  const options = {
    act: async () => {},
    app: "Notepad",
    complete: async () => {
      asked++;
      return answer;
    },
    finish: (text) => (told = text),
    map: async () => bench.notepad.items,
    store,
  };
  assert.equal(await brain.request(bench.request, options), true);
  assert.equal(asked, 1);
  assert.equal(told, "Done");
  // The same words in the same window cost no call the second time.
  assert.equal(await brain.request(bench.request, options), true);
  assert.equal(asked, 1);
});

test("a request the planner cannot make goes to the old path", async () => {
  const brain = require("../app/plan");
  const options = {
    act: async () => {},
    app: "Notepad",
    finish: () => {},
    map: async () => bench.notepad.items,
    store: cache.create(),
  };
  assert.equal(await brain.request("x", options), false);
  assert.equal(
    await brain.request("x", {
      ...options,
      complete: async () => "not json",
    }),
    false,
  );
  assert.equal(
    await brain.request("x", {
      ...options,
      complete: async () => answer,
      review: true,
    }),
    false,
  );
  assert.equal(
    await brain.request("x", { ...options, map: async () => [] }),
    false,
  );
});

test("a plan that stops after some steps says so instead of pretending", async () => {
  const brain = require("../app/plan");
  let told = "";
  const done = await brain.request("click Save", {
    act: async () => {},
    app: "Notepad",
    complete: async () =>
      JSON.stringify({
        steps: [
          { action: "click", target: "Edit" },
          { action: "click", target: "Frobnicate" },
        ],
      }),
    finish: (text) => (told = text),
    map: async () => bench.notepad.items,
    store: cache.create(),
    // The app's own translation does the filling in; the identity one here
    // does the same substitution so the words can be checked.
    tr: (text, values) =>
      text.replace(/\{(\w+)\}/g, (_, name) => String(values?.[name] ?? "")),
  });
  assert.equal(done, true);
  assert.match(told, /Did 2 steps/);
  assert.match(told, /Frobnicate/);
  // The reason is in the words the person reads, not a code.
  assert.match(told, /not on the screen/);
});

test("a plan the model cannot make says so, and the old way takes over", async () => {
  const brain = require("../app/plan");
  const lines = [];
  const notes = [];
  const answered = await brain.request("click Save", {
    act: async () => {},
    app: "Notepad",
    complete: async () => "I would rather not answer in JSON.",
    fallback: (text) => lines.push(text),
    finish: () => {},
    map: async () => bench.notepad.items,
    note: (entry) => notes.push(entry),
    store: cache.create(),
  });
  assert.equal(answered, false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /doing it the old way/);
  // The raw answer and the reason are kept, so a wrong plan can be told from a
  // prompt that asked for the wrong thing.
  assert.equal(notes[0].ok, false);
  assert.match(notes[0].raw, /rather not answer/);
  assert.match(notes[0].why, /JSON/);
});

test("a plan that cannot start is not reported as done", async () => {
  const brain = require("../app/plan");
  let told = "";
  const lines = [];
  const answered = await brain.request("click Save", {
    act: async () => {},
    app: "Notepad",
    complete: async () =>
      JSON.stringify({ steps: [{ action: "click", target: "Frobnicate" }] }),
    fallback: (text) => lines.push(text),
    finish: (text) => (told = text),
    map: async () => bench.notepad.items,
    store: cache.create(),
  });
  assert.equal(answered, false);
  assert.equal(told, "");
  // The person is told which path they are getting, not left to guess.
  assert.equal(lines.length, 1);
  assert.match(lines[0], /doing it the old way/);
});

test("the run publishes its steps and which one is happening", async () => {
  const brain = require("../app/plan");
  const seen = [];
  const done = await brain.request(bench.request, {
    act: async () => {},
    app: "Notepad",
    complete: async () => answer,
    finish: () => {},
    map: async () => bench.notepad.items,
    show: (plan) => seen.push(plan),
    store: cache.create(),
  });
  assert.equal(done, true);
  // The bar is told what the plan is before it starts, after every step, and
  // that it is over at the end.
  // One before the first step, one after each of the five, and the end.
  assert.equal(seen.length, 7);
  assert.deepEqual(seen[0].steps, [
    "open notepad",
    "click Document",
    "type hello",
    "open files",
    "click Documents",
  ]);
  assert.equal(seen[0].done, 0);
  assert.equal(seen[3].done, 3);
  assert.equal(seen.at(-1), null);
});

test("a step that names a control does not read the screen twice to check itself", async () => {
  let reads = 0;
  const screen = (name) => ({
    items: [{ name, role: "button", x: 10, y: 10 }],
    title: "Notepad",
  });
  const planned = {
    steps: [
      {
        action: "click",
        target: "Save",
        expect: { control: "Saved" },
      },
    ],
  };
  const result = await run(planned, {
    map: async () => {
      reads++;
      return [{ name: "Save", role: "button", x: 10, y: 10 }];
    },
    act: async () => {},
    // The grounding read is the baseline, so this is only called for the
    // "after" look, and only once.
    observe: async () => screen("Saved"),
  });
  assert.equal(result.stopped, "");
  assert.equal(reads, 1, "one read to ground the step");
});
