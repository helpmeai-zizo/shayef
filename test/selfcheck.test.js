// The check he runs himself: one window it opens, one line typed and read back,
// and the window closed without saving anything.
const test = require("node:test");
const assert = require("node:assert/strict");
const selfcheck = require("../app/selfcheck");
const { translate } = require("../app/i18n");

const window = (name) => [{ name, role: "edit", x: 10, y: 10 }];

test("a check that types and reads the line back says the screen worked", async () => {
  const events = [];
  let typed = "";
  const result = await selfcheck.run({
    open: async () => (events.push("open"), 7),
    read: async () => (typed ? window(typed) : window("Text editor")),
    type: async (text) => {
      typed = text;
      events.push("type");
    },
    close: async (pid) => events.push("close:" + pid),
  });
  assert.equal(result.ok, true);
  assert.equal(result.stopped, "");
  assert.deepEqual(events, ["open", "type", "close:7"]);
  assert.match(selfcheck.sentence(result), /The screen worked/);
});

test("a window that never appears is reported, and nothing is left open", async () => {
  const closed = [];
  const result = await selfcheck.run({
    open: async () => 9,
    read: async () => [],
    type: async () => assert.fail("nothing should be typed"),
    close: async (pid) => closed.push(pid),
    tries: 3,
  });
  assert.equal(result.ok, false);
  assert.equal(result.stopped, "no-window");
  assert.deepEqual(closed, [9]);
  assert.match(
    selfcheck.sentence(result),
    /Nothing on your machine was changed/,
  );
});

test("typing that does not reach the window is the answer, not a success", async () => {
  const closed = [];
  const result = await selfcheck.run({
    open: async () => 3,
    read: async () => window("Text editor"),
    type: async () => {},
    close: async (pid) => closed.push(pid),
    tries: 3,
  });
  assert.equal(result.ok, false);
  assert.equal(result.stopped, "not-typed");
  assert.deepEqual(closed, [3]);
  assert.match(selfcheck.sentence(result), /Nothing was saved/);
});

test("a check that throws still closes what it opened", async () => {
  const closed = [];
  const result = await selfcheck.run({
    open: async () => 4,
    read: async () => window("Text editor"),
    type: async () => {
      throw Error("no keyboard");
    },
    close: async (pid) => closed.push(pid),
  });
  assert.equal(result.ok, false);
  assert.match(result.stopped, /^failed:no keyboard/);
  assert.deepEqual(closed, [4]);
  assert.match(selfcheck.sentence(result), /no keyboard/);
});

test("the answer is in his language, and the line is his line", async () => {
  const say = (text, values) => translate("ar", text, values);
  const done = selfcheck.run({
    open: async () => 1,
    read: async () => window(selfcheck.line),
    type: async () => {},
    close: async () => {},
  });
  const result = await done;
  assert.equal(result.ok, true);
  assert.match(selfcheck.sentence(result, say), /الشاشة اشتغلت/);
  assert.match(selfcheck.line, /[\u0600-\u06FF]/);
});
