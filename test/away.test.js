// The power block and the report he reads when he comes back.
const test = require("node:test");
const assert = require("node:assert/strict");
const awake = require("../app/awake");
const away = require("../app/away");
const { because } = require("../app/plan/because");
const { translate } = require("../app/i18n");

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
    stopped: "“Export” is not on the screen.",
    at: "2026-12-26T23:10:00.000Z",
  });
  assert.match(text, /Request: جهز فيديو النهاردة/);
  assert.match(text, /Steps done: 2/);
  assert.match(text, /- open Daily/);
  assert.match(text, /- click Edit/);
  assert.match(text, /Stopped: “Export” is not on the screen\./);
  const clean = away.report({
    request: "scroll down",
    done: [{ action: "scroll" }],
  });
  assert.match(clean, /Stopped: no, it finished/);
});

test("the report is written in his own language", () => {
  const say = (text, values) => translate("ar", text, values);
  const text = away.report(
    {
      request: "جهز فيديو النهاردة",
      done: [{ action: "click", target: "Edit" }],
      stopped: "مش موجود",
      at: "2026-12-26T23:10:00.000Z",
    },
    say,
  );
  assert.match(text, /الطلب: /);
  assert.match(text, /خطوات اتعملت: 1/);
  assert.match(text, /وقف: مش موجود/);
  const clean = away.report({ request: "افتح الملف" }, say);
  assert.match(clean, /وقف: لأ، خلّص/);
});

test("a stop says the same words on screen and in the report", () => {
  const words = {
    missing: (target) => `“${target}” is not on the screen.`,
    tried: (target, routes) =>
      `“${target}” is not on the screen, even after ${routes}.`,
    route: (name) => ({ nearer: "a nearer name", menu: "the menu" })[name],
    changed: "that step changed nothing.",
    unsupported: "this build cannot do that step.",
    stoppedShort: "the plan stopped.",
  };
  assert.equal(because("missing:Export"), "“Export” is not on the screen.");
  assert.equal(
    because("missing:Export", ["again+nearer"]),
    "“Export” is not on the screen, even after reading it again and a nearer name.",
  );
  assert.equal(because("missing:Export", [], words), words.missing("Export"));
  assert.equal(because("not-done:click"), "that step changed nothing.");
  assert.equal(because(""), "");
  const text = away.report({
    request: "جهز فيديو",
    done: [{ action: "click", target: "Edit" }],
    stopped: because("missing:Export", ["again+nearer"]),
  });
  assert.match(text, /Stopped: “Export” is not on the screen, even after/);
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

test("a task leaves a report when he was away, or when it simply ran long", () => {
  // He was not at the machine.
  assert.equal(away.leave({ idle: 60, ms: 1000 }), "away");
  // He stayed, but the task ran past a minute, so he may have missed the end.
  assert.equal(away.leave({ idle: 0, ms: away.long }), "long");
  assert.equal(away.leave({ idle: 12, ms: 20000 }), "");
  assert.equal(away.leave(), "");
});

test("a report written while the task is still going says so", () => {
  const text = away.report({
    request: "جهز فيديو النهاردة",
    done: [{ action: "click", target: "Edit" }],
    running: true,
    at: "2026-12-26T23:10:00.000Z",
  });
  assert.match(text, /Still running when this was written\./);
  // A finished task never carries that line, so the two cannot be confused.
  const done = away.report({ request: "افتح الملف", done: [] });
  assert.doesNotMatch(done, /Still running/);
});

test("the note he gets after a task that never finished says how far it got", () => {
  const text = away.leftoverNote({
    done: 2,
    steps: 5,
    file: "C:\\Users\\Mazen\\reports\\20261228-071500.txt",
  });
  assert.match(text, /2 of 5 steps/);
  assert.match(text, /20261228-071500\.txt/);
  // In his own language, and with the numbers still his numbers.
  const arabic = away.leftoverNote(
    { done: 2, steps: 5, file: "C:\\r\\a.txt" },
    (text, values) => translate("ar", text, values),
  );
  assert.match(arabic, /2 من 5/);
  assert.match(arabic, /a\.txt/);
});
