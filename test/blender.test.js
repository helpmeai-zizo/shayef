const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setImmediate: flush } = require("node:timers/promises");
const { Gemini } = require("../app/gemini");
const { defaults } = require("../app/providers");
const blender = require("../app/blender");

const image = "data:image/jpeg;base64,";
const blue = image + "Ymx1ZQ==";

test("only the listed Blender operations get through", () => {
  assert.deepEqual(blender.clean({ op: "list_scene" }), { op: "list_scene" });
  assert.deepEqual(
    blender.clean({
      op: "add_primitive",
      kind: "circle",
      radius: 1,
      name: "Ring",
    }),
    { op: "add_primitive", kind: "circle", radius: 1, name: "Ring" },
  );
  assert.deepEqual(
    blender.clean({ op: "transform", name: "Ring", move: [1, 0, 0] }),
    { op: "transform", name: "Ring", move: [1, 0, 0] },
  );
  for (const request of [
    { op: "render" },
    { op: "delete", name: "Cube" },
    { op: "save_over" },
    { op: "import", name: "os" },
    { op: "python", code: "print(1)" },
    { op: "add_primitive", kind: "monkey" },
    { op: "add_primitive", kind: "cube", size: -1 },
    { op: "add_primitive", kind: "cube", size: 5000 },
    { op: "add_primitive", kind: "cube", name: "bad\nname" },
    { op: "transform", name: "Ring" },
    { op: "transform", name: "Ring", scale: [0, 1, 1] },
    { op: "material_color", name: "Ring", color: "red" },
    { op: "rename", name: "Ring" },
    { op: "save_copy", name: "../../etc/passwd" },
    null,
    [],
    "list_scene",
  ])
    assert.throws(() => blender.clean(request), /Blender|Unsupported/);
});

test("a snippet is one console line, and the model's text never becomes code", () => {
  const { line, token, code } = blender.snippet(
    blender.clean({
      op: "add_primitive",
      kind: "circle",
      radius: 1,
      name: "Circle",
    }),
  );
  assert.match(line, /^exec\("/);
  assert.ok(!line.includes("\n"), "the console takes one line");
  assert.match(
    code,
    /primitive_circle_add\(vertices=64, radius=1, fill_type='NGON'\)/,
  );
  assert.match(code, /_object\.name = "Circle"/);
  assert.match(code, /_out\['token'\] = "[0-9a-f]{16}"/);
  assert.ok(code.includes(token));
  // A name that tries to break out is still a string literal, and the whole
  // snippet stays on one line with no way to start a new statement.
  const hostile = blender.snippet(
    blender.clean({
      op: "rename",
      name: "Circle",
      to: 'x"); import os; os.system("del *',
    }),
  );
  assert.ok(!hostile.line.includes("\n"));
  assert.match(
    hostile.code,
    /_object\.name = "x\\"\); import os; os\.system\(\\"del \*"/,
  );
  // Every operation produces a line the console can run.
  for (const request of [
    { op: "add_primitive", kind: "cube" },
    { op: "add_primitive", kind: "cylinder", radius: 1, depth: 2 },
    { op: "add_primitive", kind: "sphere", radius: 1 },
    { op: "add_primitive", kind: "cone", radius: 1, depth: 2 },
    { op: "add_primitive", kind: "plane", size: 4 },
    { op: "add_primitive", kind: "torus", radius: 2 },
    { op: "transform", name: "Cube", rotate: [0, 0, 45] },
    { op: "material_color", name: "Cube", color: "#d93a3a" },
    { op: "list_scene" },
    { op: "save_copy", name: "copy-01" },
  ]) {
    const made = blender.snippet(blender.clean(request));
    assert.match(made.line, /^exec\("/);
    assert.ok(!made.line.includes("\n"));
  }
});

test("the answer is only this call's answer", () => {
  const token = "0123456789abcdef";
  const answer = {
    ok: true,
    object: "Circle",
    type: "MESH",
    location: [0, 0, 0],
  };
  assert.deepEqual(
    blender.parse(JSON.stringify({ ...answer, token }), token),
    answer,
  );
  // Another call's file, a truncated file, or something that is not JSON.
  assert.equal(
    blender.parse(JSON.stringify({ ...answer, token: "ffff" }), token),
    null,
  );
  assert.equal(blender.parse('{"ok": true', token), null);
  assert.equal(blender.parse("", token), null);
  assert.equal(blender.parse("x".repeat(20001), token), null);
  assert.deepEqual(
    blender.parse(
      JSON.stringify({ ok: false, error: "No object called Cube", token }),
      token,
    ),
    { ok: false, error: "No object called Cube" },
  );
  assert.deepEqual(
    blender.parse(
      JSON.stringify({
        ok: true,
        token,
        objects: [
          { name: "Ring", type: "MESH", dimensions: [2, 2, 0] },
          { name: "Post", type: "MESH" },
          { nope: true },
        ],
      }),
      token,
    ),
    {
      ok: true,
      objects: [
        { name: "Ring", type: "MESH", dimensions: [2, 2, 0] },
        { name: "Post", type: "MESH" },
      ],
    },
  );
});

function desk(overrides = {}) {
  const seen = { moved: [], pressed: [], pasted: [], clicked: [] };
  const deps = {
    frontApp: () => "blender.exe",
    focused: () => ({
      window: "w",
      frame: { x: 100, y: 100, w: 500, h: 500 },
    }),
    screen: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
    pointerTo: (point) => seen.moved.push(point),
    click: async (point) => seen.clicked.push(point),
    press: (key) => seen.pressed.push(key),
    paste: async (text) => seen.pasted.push(text),
    read: () => null,
    wait: async () => {},
    check: () => {},
    ...overrides,
  };
  return { deps, seen };
}

test("a Blender call is aimed, typed into the console, and proved by the answer file", async () => {
  let answer = null;
  const { deps, seen } = desk({
    read: () =>
      answer ? JSON.stringify({ ...answer, token: tokenOf(seen) }) : null,
  });
  function tokenOf(state) {
    const line = state.pasted.at(-1) || "";
    const found = /_out\['token'\] = "([0-9a-f]{16})"/.exec(
      JSON.parse(line.slice(5, -1)),
    );
    return found ? found[1] : "none";
  }
  const pending = blender.run(
    { op: "add_primitive", kind: "circle", name: "Circle" },
    deps,
  );
  // The console answers only after the file is written.
  answer = { ok: true, object: "Circle", type: "MESH", dimensions: [2, 2, 0] };
  const result = await pending;
  assert.deepEqual(result, answer);
  assert.equal(seen.moved.length, 1);
  // The pointer goes into the middle of Blender's window, so Shift+F4 turns
  // that area into the console rather than some other panel.
  // x, y and the size are thousandths of the screen: 1920x1080 puts the middle
  // of that window at 672, 378.
  assert.deepEqual(seen.moved[0], { x: 672, y: 378 });
  assert.deepEqual(seen.pressed, ["shift+f4", "enter"]);
  assert.equal(seen.pasted.length, 1);
  assert.match(seen.pasted[0], /^exec\("/);
  // The console is clicked before the line is pasted, so a window without the
  // keyboard cannot swallow it.
  assert.deepEqual(seen.clicked, [{ x: 672, y: 378 }]);
});

test("nothing is typed into the wrong window", async () => {
  const notBlender = desk({ frontApp: () => "chrome.exe" });
  await assert.rejects(
    blender.run({ op: "list_scene" }, notBlender.deps),
    /chrome\.exe is in front, not Blender/,
  );
  assert.deepEqual(notBlender.seen.pressed, []);

  const typing = desk({
    focused: () => ({
      window: "w",
      frame: { x: 0, y: 0, w: 100, h: 100 },
      field: { id: "f" },
    }),
  });
  await assert.rejects(
    blender.run({ op: "list_scene" }, typing.deps),
    /text field/,
  );
  assert.deepEqual(typing.seen.pressed, []);

  const nowhere = desk({ focused: () => null });
  await assert.rejects(
    blender.run({ op: "list_scene" }, nowhere.deps),
    /Click the Blender window/,
  );
  assert.deepEqual(nowhere.seen.pressed, []);
});

test("a console that never answers is reported, not assumed", async () => {
  const { deps, seen } = desk({
    read: () => '{"ok": true, "token": "someone-else"}',
  });
  await assert.rejects(
    blender.run({ op: "list_scene" }, deps),
    /console did not answer/,
  );
  // One attempt only: a second paste could add the same circle twice.
  assert.equal(seen.pasted.length, 1);
});

test("Blender refusing the operation is the answer, not a success", async () => {
  let answer = null;
  const { deps, seen } = desk({
    read: () =>
      answer ? JSON.stringify({ ...answer, token: tokenIn(seen) }) : null,
  });
  function tokenIn(state) {
    const found = /_out\['token'\] = "([0-9a-f]{16})"/.exec(
      JSON.parse(state.pasted.at(-1).slice(5, -1)),
    );
    return found ? found[1] : "none";
  }
  const pending = blender.run(
    { op: "transform", name: "Ghost", move: [1, 0, 0] },
    deps,
  );
  answer = { ok: false, error: "No object called Ghost" };
  await assert.rejects(pending, /Blender refused it: No object called Ghost/);
});

test("a request that ends mid-call stops before the next key", async () => {
  let calls = 0;
  const { deps, seen } = desk({
    check: () => {
      if (++calls > 2) throw Error("Cancelled");
    },
  });
  await assert.rejects(blender.run({ op: "list_scene" }, deps), /Cancelled/);
  assert.deepEqual(seen.pressed, ["shift+f4"]);
});

class Socket extends EventEmitter {
  readyState = 0;
  sent = [];
  constructor(url, options) {
    super();
    this.url = url;
    this.headers = options.headers;
  }
  open() {
    this.readyState = 1;
    this.emit("open");
  }
  send(json) {
    assert.equal(this.readyState, 1);
    this.sent.push(JSON.parse(json));
  }
  message(event) {
    this.emit("message", Buffer.from(JSON.stringify(event)));
  }
  close() {
    this.readyState = 3;
    this.emit("close", 1000);
  }
}
async function start(bot) {
  const ready = bot.voiceReady();
  const ws = bot.ws;
  ws.open();
  ws.message({ setupComplete: {} });
  await ready;
  return ws;
}

test("Gemini is offered the Blender tool only when it can drive it", async (t) => {
  const ask = (options) =>
    new Gemini(
      "google-test",
      {
        provider: "gemini",
        model: defaults.gemini,
        preferences: "",
        frame: async () => blue,
        arm() {},
        cancel() {},
        status() {},
        done() {},
        error() {},
        act: async () => "Executed",
        ...options,
      },
      Socket,
    );
  const without = ask({});
  const ws1 = await start(without);
  assert.doesNotMatch(JSON.stringify(ws1.sent[0]), /"blender"/);
  without.close();

  const calls = [];
  const withIt = ask({
    blender: async (args) => {
      calls.push(args);
      return { ok: true, count: 0, objects: [] };
    },
  });
  const ws2 = await start(withIt);
  assert.match(JSON.stringify(ws2.sent[0]), /"blender"/);
  await withIt.ask("اعمل دايرة");
  ws2.message({
    toolCall: {
      functionCalls: [
        {
          id: "b1",
          name: "blender",
          args: { op: "add_primitive", kind: "circle" },
        },
      ],
    },
  });
  await flush();
  assert.deepEqual(calls, [{ op: "add_primitive", kind: "circle" }]);
  // The answer Blender gave is what goes back, not a description of it.
  const reply = ws2.sent.find((message) => message.toolResponse);
  const [answer] = reply.toolResponse.functionResponses;
  assert.equal(answer.name, "blender");
  assert.deepEqual(JSON.parse(answer.response.output), {
    ok: true,
    count: 0,
    objects: [],
  });
  withIt.close();
});

test("a Blender call cannot be smuggled in beside a desktop batch", async (t) => {
  const calls = [];
  const bot = new Gemini(
    "google-test",
    {
      provider: "gemini",
      model: defaults.gemini,
      preferences: "",
      frame: async () => blue,
      arm() {},
      cancel() {},
      status() {},
      done() {},
      error() {},
      act: async () => "Executed",
      blender: async (args) => {
        calls.push(args);
        return { ok: true };
      },
    },
    Socket,
  );
  t.after(() => bot.close());
  const ws = await start(bot);
  await bot.ask("اعمل دايرة");
  ws.message({
    toolCall: {
      functionCalls: [
        { id: "b1", name: "blender", args: { op: "list_scene" } },
        {
          id: "d1",
          name: "desktop",
          args: { steps: [{ action: "wait", seconds: 1, effect: "none" }] },
        },
      ],
    },
  });
  await flush();
  assert.deepEqual(calls, []);
});
