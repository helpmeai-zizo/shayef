// When the plan's own words do not find a control, the app tries another route
// before giving up: read the screen again, take the nearest name, use the
// keyboard, or open the menu. Every route grounds on a control that is really
// there, and none of them presses anything that is not on the screen.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("../app/plan/run");
const { parse } = require("../app/plan/parse");

const screen = (names) =>
  names.map((name, index) => ({
    name,
    role: "button",
    x: 40 + index * 30,
    y: 20,
  }));
const quiet = { items: [] };

const one = (target, expect) =>
  parse(
    JSON.stringify({
      steps: [{ action: "click", target, ...(expect ? { expect } : {}) }],
    }),
  );

test("a control that was missed on the first read is found on the second", async () => {
  let reads = 0;
  const acted = [];
  const result = await run(one("Save"), {
    // The first read is the one the plan was grounded on; the next one has it.
    map: async () => (reads++ === 0 ? screen(["Edit"]) : screen(["Save"])),
    act: async (steps) => acted.push(...steps),
    observe: async () => quiet,
  });
  assert.equal(result.stopped, "");
  assert.equal(result.done.length, 1);
  assert.equal(acted[0].text, "Save");
  assert.deepEqual(result.routes, ["again"]);
});

test("a longer name that means the same is taken when nothing else is close", async () => {
  const acted = [];
  const result = await run(one("save document"), {
    map: async () => screen(["Edit", "Save as", "Close"]),
    act: async (steps) => acted.push(...steps),
    observe: async () => quiet,
  });
  assert.equal(result.stopped, "");
  assert.equal(acted[0].text, "Save as");
  assert.deepEqual(result.routes, ["again+nearer"]);
});

test("a name next to a look-alike never presses the look-alike", async () => {
  // The report from the field: «دوس على علامة اليوتيوب» opened Facebook. Two
  // icons in one row score alike, so the nearest-name route must decline
  // rather than press the wrong one. Pressing nothing is the honest answer.
  const acted = [];
  const result = await run(one("علامة اليوتيوب"), {
    map: async () => screen(["Facebook", "Twitter", "LinkedIn"]),
    act: async (steps) => acted.push(...steps),
    observe: async () => quiet,
  });
  assert.equal(
    acted.filter((step) => step.action === "click").length,
    0,
    "no control may be pressed",
  );
  assert.notEqual(result.stopped, "");
});

test("a name next to a look-alike is pressed when the name itself is there", async () => {
  const acted = [];
  const result = await run(one("يوتيوب"), {
    map: async () => screen(["فيسبوك", "يوتيوب", "تويتر"]),
    act: async (steps) => acted.push(...steps),
    observe: async () => quiet,
  });
  assert.equal(result.stopped, "");
  assert.equal(acted[0].text, "يوتيوب");
});

test("the keyboard does the job when there is no control to press", async () => {
  const acted = [];
  const result = await run(one("Save"), {
    map: async () => screen(["Edit", "View"]),
    act: async (steps) => acted.push(...steps),
    observe: async () => quiet,
  });
  assert.equal(result.stopped, "");
  // The step is done by the key, and the key is the only thing sent.
  assert.deepEqual(acted, [{ action: "press", text: "control+s" }]);
  assert.equal(result.done[0].route, "keys");
  assert.deepEqual(result.routes, ["again+nearer+keys"]);
});

test("the menu is opened before the last word", async () => {
  const acted = [];
  const result = await run(one("Properties"), {
    // Nothing on the screen until the menu is opened.
    map: async () =>
      acted.some((step) => step.text === "alt")
        ? screen(["Properties", "Rename"])
        : screen(["Edit", "View"]),
    act: async (steps) => acted.push(...steps),
    observe: async () => quiet,
  });
  assert.equal(result.stopped, "");
  assert.deepEqual(acted[0], { action: "press", text: "alt" });
  assert.equal(acted[1].text, "Properties");
  assert.deepEqual(result.routes, ["again+nearer+menu"]);
});

test("nothing is pressed that is not on the screen, and the stop says what was tried", async () => {
  const acted = [];
  const result = await run(one("Frobnicate"), {
    map: async () => screen(["Edit", "View", "Close"]),
    act: async (steps) => acted.push(...steps),
    observe: async () => quiet,
    replan: async () => null,
  });
  assert.match(result.stopped, /missing:Frobnicate/);
  // The menu was opened, then closed again so the screen is as it was found.
  // No click was ever invented.
  assert.deepEqual(acted, [
    { action: "press", text: "alt" },
    { action: "press", text: "escape" },
  ]);
  assert.deepEqual(result.routes, ["again+nearer+menu"]);
});

test("a key that leaves the screen unchanged does not count as the step", async () => {
  const acted = [];
  const result = await run(one("Save", { control: "Saved", appears: true }), {
    map: async () => screen(["Edit"]),
    act: async (steps) => acted.push(...steps),
    // The title never says Saved, so the key did not do what the step said.
    observe: async () => quiet,
    replan: async () => null,
  });
  assert.match(result.stopped, /missing:Save/);
  assert.equal(result.done.length, 0);
});

test("a screen that has stopped changing is not waited on again", async () => {
  // The menu route waits between looks. A screen that gives the same answer
  // twice is not going to produce the control by waiting longer, so the rest
  // of the schedule is not spent.
  let reads = 0;
  const started = Date.now();
  const result = await run(one("Properties"), {
    map: async () => {
      reads++;
      return screen(["Edit", "View"]);
    },
    act: async () => {},
    observe: async () => quiet,
    replan: async () => null,
  });
  const spent = Date.now() - started;
  assert.match(result.stopped, /missing:Properties/);
  // The full schedule is 60 + 120 + 180 + 240 = 600 ms. Stopping after two
  // looks that agree must cost less than that.
  assert.ok(spent < 600, `waited ${spent} ms`);
  assert.ok(reads >= 2);
});
