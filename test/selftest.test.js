const test = require("node:test");
const assert = require("node:assert/strict");
const { card, run } = require("../app/selftest");
const { chrome } = require("../bench/cascade/fixtures");

const edit = {
  name: "Edit",
  role: "menuitem",
  x: 120,
  y: 40,
  target: {
    window: "a".repeat(64),
    control: { id: "b".repeat(64), x: 100, y: 30, width: 40, height: 20 },
  },
};

function deps({
  items = [edit],
  after = [edit, { ...edit, name: "Undo" }],
  press = true,
  click = true,
} = {}) {
  let reads = 0;
  return {
    open: async () => true,
    close: async () => {},
    map: async () => (reads++ === 0 ? items : after),
    press: async () => press,
    click: async () => click,
    wait: async () => {},
    now: (() => {
      let at = 0;
      return () => (at += 120);
    })(),
  };
}

test("a click that changes the window is reported as a change", async () => {
  const report = await run(deps());
  assert.equal(report.steps, 1);
  assert.equal(report.modelCalls, 0);
  assert.equal(report.changed, true);
  assert.match(card(report), /Did the screen change: yes/);
  assert.match(card(report), /Pressed “Edit”/);
});

test("a click that changes nothing says so, and never claims success", async () => {
  const report = await run(deps({ after: [edit] }));
  assert.equal(report.changed, false);
  const text = card(report);
  assert.match(text, /Did the screen change: no/);
  assert.doesNotMatch(text, /yes/);
  assert.match(text, /cannot send input|looked the same/);
});

test("a window with no such control is reported, not invented", async () => {
  const report = await run(deps({ items: chrome.items, after: chrome.items }));
  assert.equal(report.steps, 0);
  assert.equal(report.changed, false);
  assert.match(card(report), /could not find the control/i);
});

test("the card carries the numbers from that run, not an example", async () => {
  const report = await run(deps());
  const text = card(report);
  assert.match(text, new RegExp(`Steps: ${report.steps}`));
  assert.match(
    text,
    new RegExp(`Times it asked the model: ${report.modelCalls}`),
  );
  assert.match(text, new RegExp(`Time: ${(report.ms / 1000).toFixed(2)} s`));
});

test("Notepad cannot be opened, and the card says that in one line", async () => {
  const report = await run({ ...deps(), open: async () => false });
  assert.equal(report.changed, false);
  assert.match(card(report), /Could not open Notepad/);
});
