// The power block and the report he reads when he comes back.
const test = require("node:test");
const assert = require("node:assert/strict");
const awake = require("../app/awake");
const away = require("../app/away");

test("the machine is held awake once, and let go once, whichever way out comes first", () => {
  const calls = [];
  const held = awake.create({
    start: () => (calls.push("start"), 7),
    stop: (id) => calls.push("stop:" + id),
  });
  assert.equal(held.hold(), true);
  // A second request while the first is running does not hold it twice.
  assert.equal(held.hold(), false);
  assert.equal(held.release(), true);
  assert.equal(held.release(), false);
  assert.deepEqual(calls, ["start", "stop:7"]);
  // And it can be held again for the next task.
  assert.equal(held.hold(), true);
  assert.deepEqual(calls, ["start", "stop:7", "start"]);
});

test("a machine that is already being held elsewhere is not held twice", () => {
  let starts = 0;
  const held = awake.create({
    start: () => (starts++, 1),
    stop: () => {},
    held: () => true,
  });
  assert.equal(held.hold(), false);
  assert.equal(starts, 0);
  assert.equal(held.release(), false);
});

test("the report says what was asked, what ran and where it stopped", () => {
  const text = away.report({
    request: "جهز فيديو النهاردة",
    done: [
      { action: "open", target: "Daily" },
      { action: "click", target: "Edit" },
    ],
    stopped: "missing:Export",
    tried: "again+nearer+menu",
    at: "2026-12-26T23:10:00.000Z",
  });
  assert.match(text, /Request: جهز فيديو النهاردة/);
  assert.match(text, /Steps done: 2/);
  assert.match(text, /- open Daily/);
  assert.match(text, /- click Edit/);
  assert.match(text, /Stopped: missing:Export \(tried: again\+nearer\+menu\)/);
  const clean = away.report({
    request: "scroll down",
    done: [{ action: "scroll" }],
  });
  assert.match(clean, /Stopped: no, it finished/);
});

test("reports are named in order and the newest few are kept", () => {
  const at = new Date(2026, 11, 26, 23, 5, 9);
  assert.equal(away.name(at), "20261226-230509.txt");
  const list = Array.from(
    { length: 30 },
    (_, i) => "20261226-" + String(i).padStart(6, "0") + ".txt",
  );
  const kept = away.keep(list);
  assert.equal(kept.length, away.limits);
  assert.equal(kept.at(-1), list.at(-1));
});
