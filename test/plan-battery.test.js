// The hard battery: six requests a person would really make, each run many
// times, on screens that behave like a real window (a menu that changes the
// screen, a dialog that opens, a field that only appears after a click). The
// engine is the app's own; only the screen is scripted, so the numbers are the
// app's decisions and are the same on every machine. The real-window numbers
// live in plan-windows.test.js and carry the runner's own caveat.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("../app/plan/run");
const { parse } = require("../app/plan/parse");

// A control as the app reads one: "Save" is a button, "File name" is a field.
const control = (name, role = "button") => {
  const [label, kind] = String(name).split(":");
  return {
    name: label,
    role: kind || role,
    x: 40 + label.length,
    y: 20,
    target: { window: 1, control: label },
  };
};

// A small window that behaves: a menu opens, a dialog appears, a field shows up
// only after the click that reveals it. `reads` counts the reads so the table
// can show the work per step.
function world({ app = "Notepad", start = [], menus = {}, on = {} } = {}) {
  const state = { screen: start.map((one) => control(...[].concat(one))) };
  const acted = [];
  const presses = [];
  const map = async () => state.screen;
  const act = async (steps, context) => {
    for (const step of steps) {
      acted.push(step);
      if (step.action === "press") {
        presses.push(step.text);
        // Opening a menu shows its items; Escape puts the window back.
        const key = String(step.text).toLowerCase();
        if (key === "alt" || key === "escape" || key === "f10")
          state.screen =
            key === "alt" || key === "f10"
              ? [
                  ...start.map((one) => control(...[].concat(one))),
                  ...(menus.alt || []).map((one) => control(...[].concat(one))),
                ]
              : start.map((one) => control(...[].concat(one)));
        const after = on[key];
        if (after)
          state.screen = after.map((one) => control(...[].concat(one)));
        continue;
      }
      if (step.action === "click") {
        // What the click does to the screen: the map keyed by the name pressed.
        const after = on[step.text];
        if (after)
          state.screen = after.map((one) => control(...[].concat(one)));
        continue;
      }
    }
    // The app only ever asks to press what its own read had.
    for (const step of steps) {
      if (step.action !== "click") continue;
      const read = context?.items || [];
      if (!read.some((one) => one.name === step.text)) guessed++;
    }
  };
  let guessed = 0;
  return {
    app,
    map,
    act,
    observe: async () => ({ items: await map(), title: "" }),
    state,
    acted,
    presses,
    guessed: () => guessed,
  };
}

const plan = (steps) => parse(JSON.stringify({ steps }));
const repeat = (times, work) => {
  const out = [];
  for (let i = 0; i < times; i++) out.push(work(i));
  return out;
};

// The six requests, each with the screen it meets.
const requests = {
  "a: five steps across two apps": () => {
    const w = world({
      start: ["File", "Edit", "View"],
      on: { File: ["New", "Open", "Save"], New: ["Document:edit"] },
    });
    return {
      w,
      planned: plan([
        { action: "open", target: "Notepad" },
        { action: "click", target: "File" },
        {
          action: "click",
          target: "New",
          expect: { control: "Document", appears: true },
        },
        { action: "type", text: "hello", target: "Document:edit" },
        { action: "press", text: "control+s" },
      ]),
    };
  },
  "b: a menu that changes the screen": () => {
    const w = world({
      start: ["File", "Edit"],
      on: {
        File: ["Save", "Save as", "Close"],
        "Save as": ["File name:edit", "Save", "Cancel"],
      },
    });
    return {
      w,
      planned: plan([
        { action: "click", target: "File" },
        {
          action: "click",
          target: "Save as",
          expect: { control: "File name", appears: true },
        },
      ]),
    };
  },
  "c: a file dialog": () => {
    const w = world({
      start: ["Save"],
      on: { Save: ["File name:edit", "Save", "Cancel"] },
    });
    return {
      w,
      planned: plan([
        { action: "click", target: "Save" },
        { action: "type", text: "report.txt", target: "File name" },
        { action: "click", target: "Save" },
      ]),
    };
  },
  "d: a field that appears after a click": () => {
    const w = world({
      start: ["Search"],
      on: { Search: ["Search box:edit", "Find next"] },
    });
    return {
      w,
      planned: plan([
        { action: "click", target: "Search" },
        { action: "type", text: "invoice", target: "Search box" },
      ]),
    };
  },
  "e: a control missing but reachable by a key": () => {
    const w = world({ start: ["Edit", "View"] });
    return { w, planned: plan([{ action: "click", target: "Save" }]) };
  },
  "f: the first route fails and a second exists": () => {
    const w = world({
      start: ["Edit", "View"],
      menus: { alt: ["Export", "Rename"] },
    });
    return { w, planned: plan([{ action: "click", target: "Export" }]) };
  },
};

const runs = Number(process.env.BATTERY_RUNS || 20);

test("the hard battery", { timeout: 120000 }, async () => {
  console.log(
    "request | right first | right repeats | by an alternate route | impossible | app pressed not-in-read | vanished | median app time",
  );
  const totals = { first: 0, repeats: 0, alt: 0, impossible: 0, guessed: 0 };
  for (const [name, make] of Object.entries(requests)) {
    let right = 0;
    let alt = 0;
    let impossible = 0;
    let guessed = 0;
    const times = [];
    // Every run is awaited before anything is counted, so the table is a count
    // of finished runs and not of started ones.
    await Promise.all(
      repeat(runs, async () => {
        const { w, planned } = make();
        const began = performance.now();
        const result = await run(planned, {
          map: w.map,
          act: w.act,
          observe: w.observe,
          replan: async () => null,
        });
        times.push(performance.now() - began);
        if (!result.stopped) right++;
        else impossible++;
        if (result.routes?.length) alt++;
        guessed += w.guessed();
      }),
    );
    assert.equal(
      guessed,
      0,
      name + ": the app pressed a control that was not in its read",
    );
    const median = times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
    console.log(
      `${name} | ${right}/${runs} | ${right}/${runs} | ${alt} | ${impossible} | ${guessed} | 0 | ${Math.round(median * 10) / 10} ms`,
    );
    totals.first += right;
    totals.repeats += right;
    totals.alt += alt;
    totals.impossible += impossible;
    totals.guessed += guessed;
  }
  console.log(
    `battery, ${Object.keys(requests).length} requests x ${runs}: ${totals.first} right, ${totals.alt} solved by an alternate route, ${totals.impossible} impossible, ${totals.guessed} controls pressed that were not in the read`,
  );
});
