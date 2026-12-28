const test = require("node:test");
const assert = require("node:assert/strict");
const { decide, elements, expectationFor, run } = require("../app/cascade");
const { request } = run;
const { pick, rank, score } = require("../app/cascade/ground");
const { danger, route } = require("../app/cascade/routes");
const { plan, fieldName } = require("../app/cascade/rules");
const {
  quoted,
  segments,
  split,
  stripFiller,
  tokens,
} = require("../app/cascade/text");
const { run: bench, sameSteps } = require("../scripts/cascade-bench");
const {
  chrome,
  dialog,
  settings,
  tasks,
} = require("../bench/cascade/fixtures");

const click = (text) => ({ action: "click", text });

test("a request that names a control is answered from the element tree", () => {
  const result = plan("click Book now", chrome.items, { platform: "win32" });
  assert.equal(result.route, "click");
  assert.equal(result.steps.length, 1);
  assert.equal(result.steps[0].action, "click");
  assert.equal(result.steps[0].text, "Book now");
  assert.ok(result.score >= 0.8);
});

test("a control's name without a verb is still a request to press it", () => {
  const { explorer } = require("../bench/cascade/fixtures");
  const result = plan("Documents", explorer.items, { platform: "win32" });
  assert.equal(result?.route, "click");
});

test("two controls with one name are not guessed between", () => {
  const found = pick(chrome.items, "sign in", "click");
  assert.equal(found, null);
  const scored = rank(chrome.items, "sign in", "click").filter(
    (entry) => entry.score >= 0.8,
  );
  assert.equal(scored.length, 2);
});

test("a longer name that shares a word does not beat the exact one", () => {
  assert.equal(pick(dialog.items, "save as", "click").item.name, "Save as");
  assert.equal(pick(dialog.items, "save", "click").item.name, "Save");
});

test("the same request in Arabic finds the English label", () => {
  const result = plan("دوس حفظ", dialog.items, { platform: "win32" });
  assert.equal(result?.steps[0].text, "Save");
});

test("typing names the words and the box, and both come from the tree", () => {
  const result = plan(
    'type "cheap flights to cairo" in the Address and search bar',
    chrome.items,
    {
      platform: "win32",
    },
  );
  assert.deepEqual(
    result.steps.map((step) => step.action),
    ["click", "type"],
  );
  assert.equal(result.steps[0].text, "Address and search bar");
  assert.equal(result.steps[1].text, "cheap flights to cairo");
});

test("typing with no box named goes to whatever has the caret", () => {
  const result = plan('type "hello"', chrome.items, { platform: "win32" });
  assert.deepEqual(result.steps, [{ action: "type", text: "hello" }]);
});

test("a switch is read before it is pressed", () => {
  const off = plan("turn on Bluetooth", settings.items, { platform: "win32" });
  assert.equal(off.steps.length, 1);
  assert.equal(off.steps[0].text, "Bluetooth");
  const on = plan("turn on Night light", settings.items, { platform: "win32" });
  assert.equal(on.already, true);
  assert.deepEqual(on.steps, []);
});

test("keys, apps and scrolling never need the screen", () => {
  for (const [task, action] of [
    ["open a new tab", "press"],
    ["go back", "press"],
    ["scroll down", "scroll"],
    ["open Notepad", "open"],
  ]) {
    const result = plan(task, [], { platform: "win32" });
    assert.equal(result?.steps[0].action, action, task);
  }
});

test("a key phrase is not mistaken for a control called Back", () => {
  const result = plan("go back", chrome.items, { platform: "win32" });
  assert.equal(result.steps[0].action, "press");
  assert.equal(result.steps[0].text, "alt+left");
});

test("the words that cannot be undone are marked before anything runs", () => {
  assert.equal(danger("delete this folder"), true);
  assert.equal(danger("امسح الملف"), true);
  assert.equal(danger("click Save"), false);
  const asked = route("click Delete");
  assert.equal(asked.confirm, true);
});

test("a question is not turned into a step", async () => {
  const result = await decide(
    "what does this page say about the price?",
    chrome,
  );
  assert.equal(result.handoff, "answer");
});

test("an element the tree does not have goes to a picture, not a guess", async () => {
  const result = await decide("click the picture of the truck", chrome);
  assert.equal(result.handoff, "look");
  assert.equal(result.reason, "no-element");
});

test("one call about the element, with names and no image", async () => {
  const seen = [];
  const ask = async (question) => {
    seen.push(question);
    const row = question.controls.find(([, , name]) => name === "Book now");
    return { ref: row[0] };
  };
  const result = await decide("click the thing that books the flight", chrome, {
    ask,
  });
  assert.equal(result.source, "model-pick");
  assert.equal(result.roundTrips, 1);
  assert.equal(result.steps[0].text, "Book now");
  assert.equal(seen.length, 1);
  // Nothing but a name, a role and a place leaves the computer.
  for (const row of seen[0].controls) assert.equal(row.length, 5);
  assert.equal(seen[0].image, undefined);
});

test("a model that answers nothing leaves the request to the caller", async () => {
  const result = await decide("click the thing that books the flight", chrome, {
    ask: async () => null,
  });
  assert.equal(result.handoff, "look");
});

test("a model that throws does not stop the request", async () => {
  const result = await decide("click the thing that books the flight", chrome, {
    ask: async () => {
      throw Error("network");
    },
  });
  assert.equal(result.handoff, "look");
});

test("a menu item closes its menu, which the app can check alone", () => {
  assert.deepEqual(expectationFor({ role: "menuitem", name: "Export" }), {
    control: "Export",
    appears: false,
  });
  assert.equal(expectationFor({ role: "button", name: "Save" }), undefined);
});

test("only controls the route can use are offered to a model", () => {
  const { rows } = elements(chrome.items, "type");
  assert.ok(rows.every(([, role]) => ["edit", "combobox"].includes(role)));
  assert.ok(rows.length >= 1);
});

test("a quoted string wins over the rest of the sentence", () => {
  assert.deepEqual(quoted('type "hello there" in the box'), {
    text: "hello there",
    around: "type   in the box",
  });
  assert.equal(quoted("no quotes here"), null);
});

test("polite words and Arabic connectors are dropped, not matched", () => {
  assert.equal(stripFiller("please click Save"), "click save");
  assert.deepEqual(tokens("الإعدادات"), tokens("اعدادات"));
  assert.ok(segments("open Settings then click Save").length === 2);
});

test("a name that only shares a short word scores below the floor", () => {
  assert.ok(
    score({ name: "Bookmark this tab", role: "button" }, "book", "click") < 0.8,
  );
  assert.ok(score({ name: "Book", role: "button" }, "book", "click") >= 0.9);
});

test("the field a request names is the last thing after in", () => {
  assert.equal(fieldName('type "x" in the search box'), "search box");
  assert.equal(fieldName('type "x" في خانة البحث'), "خانة البحث");
  assert.equal(fieldName("type hello"), "");
});

test("every everyday task is decided, and most need no model at all", async () => {
  const { rows, totals } = await bench();
  for (const row of rows) assert.equal(row.correct, true, row.name);
  assert.equal(totals.tasks, tasks.length);
  assert.ok(totals.roundTrips < totals.legacyRoundTrips / 4);
  assert.ok(totals.localMs < 20);
});

test("the bench compares steps the way a person would", () => {
  assert.equal(sameSteps([click("Save")], [click("Save")]), true);
  assert.equal(sameSteps([click("Save")], [click("save")]), true);
  assert.equal(sameSteps([click("Save")], [click("Save as")]), false);
  assert.equal(sameSteps([], [click("Save")]), false);
});

// The wiring, without Electron: what the app would run, and what it would
// leave to the model, for the same request.
function harness({ items = chrome.items, epoch = () => 7 } = {}) {
  const calls = { act: [], finish: [], map: 0, note: [] };
  return {
    calls,
    options: {
      act: async (steps) => {
        calls.act.push(steps);
        return "Done";
      },
      epoch,
      finish: (text) => calls.finish.push(text),
      language: "en",
      map: async () => {
        calls.map++;
        return items;
      },
      note: (entry) => calls.note.push(entry),
      platform: "win32",
      token: 7,
      tr: (text) => text,
    },
  };
}

test("a key request is run without reading the window", async () => {
  const { calls, options } = harness();
  const handled = await request("open a new tab", options);
  assert.equal(handled, true);
  assert.equal(calls.map, 0);
  assert.equal(calls.act.length, 1);
  assert.equal(calls.act[0][0].text, "primary+t");
  assert.deepEqual(calls.finish, ["Done"]);
  assert.equal(calls.note[0].roundTrips, 0);
});

test("a named control is read once and pressed once", async () => {
  const { calls, options } = harness();
  assert.equal(await request("click Book now", options), true);
  assert.equal(calls.map, 1);
  assert.equal(calls.act[0][0].text, "Book now");
});

test("a request the cascade cannot settle is left to the model", async () => {
  const { calls, options } = harness();
  assert.equal(await request("write a poem about the sea", options), false);
  assert.equal(calls.act.length, 0);
  assert.equal(calls.finish.length, 0);
});

test("a switch that is already on sends nothing", async () => {
  const { calls, options } = harness({ items: settings.items });
  assert.equal(await request("turn on Night light", options), true);
  assert.equal(calls.act.length, 0);
  assert.deepEqual(calls.finish, ["Done"]);
});

test("a review in progress is never taken over", async () => {
  const { calls, options } = harness();
  assert.equal(
    await request("click Book now", { ...options, review: true }),
    false,
  );
  assert.equal(calls.map, 0);
  assert.equal(calls.act.length, 0);
});

test("a cancelled request sends nothing", async () => {
  let token = 7;
  const { calls, options } = harness({ epoch: () => token });
  const pending = request("click Book now", {
    ...options,
    map: async () => {
      token = 8;
      return chrome.items;
    },
  });
  assert.equal(await pending, true);
  assert.equal(calls.act.length, 0);
});

test("a window that cannot be read is left to the model", async () => {
  const { calls, options } = harness();
  assert.equal(
    await request("click Book now", {
      ...options,
      map: async () => {
        throw Error("no access");
      },
    }),
    false,
  );
  assert.equal(calls.act.length, 0);
});

// The one question about the element. It is a plain Chat Completions request,
// so it can be checked without a network or a key.
const model = require("../app/cascade/model");

test("only connections that can be asked this way get an address", () => {
  assert.equal(
    model.address({ mode: "openai" }),
    "https://api.openai.com/v1/chat/completions",
  );
  assert.equal(
    model.address({ mode: "custom", baseUrl: "https://gw.example.com/v1" }),
    "https://gw.example.com/v1/chat/completions",
  );
  assert.equal(model.address({ mode: "custom" }), "");
  assert.equal(model.address({ mode: "chatgpt" }), "");
  assert.equal(
    model.asker({ mode: "chatgpt", key: "k", model: "m" }),
    undefined,
  );
  assert.equal(model.asker({ mode: "openai", model: "m" }), undefined);
});

test("the question carries names, not pixels", () => {
  const text = model.prompt({
    app: "Chrome",
    target: "book now",
    route: "click",
    controls: [["r1", "button", "Book now", 400, 300]],
  });
  assert.match(text, /Book now/);
  assert.doesNotMatch(text, /image|screenshot|base64|data:/i);
  assert.match(text, /JSON/);
});

test("a reply is read even when a provider wraps it", () => {
  assert.deepEqual(model.parse('```json\n{"ref":"r2"}\n```'), { ref: "r2" });
  assert.deepEqual(model.parse('{"ref":null}'), { ref: null });
  assert.equal(model.parse("I cannot"), null);
  assert.equal(model.parse(""), null);
});

function fakeFetch(reply, seen = []) {
  return async (url, options) => {
    seen.push({ url, options });
    return reply;
  };
}

test("a good answer is the element the app asked about", async () => {
  const seen = [];
  const answer = await model.pick(
    { mode: "openai", key: "secret", model: "gpt-6.1-terra" },
    {
      app: "Chrome",
      target: "book",
      controls: [["r1", "button", "Book now", 1, 2]],
    },
    {
      fetchImpl: fakeFetch(
        {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: '{"ref":"r1"}' } }],
          }),
        },
        seen,
      ),
    },
  );
  assert.deepEqual(answer, { ref: "r1" });
  assert.equal(seen[0].options.headers.authorization, "Bearer secret");
  assert.equal(JSON.parse(seen[0].options.body).model, "gpt-6.1-terra");
});

test("a refusal, a timeout and a broken body all fall through", async () => {
  const question = {
    target: "book",
    controls: [["r1", "button", "Book", 1, 2]],
  };
  const options = { mode: "openai", key: "k", model: "m" };
  for (const reply of [
    { ok: false, status: 401 },
    { ok: true, json: async () => ({}) },
    {
      ok: true,
      json: async () => {
        throw Error("bad json");
      },
    },
  ])
    assert.equal(
      await model.pick(options, question, { fetchImpl: fakeFetch(reply) }),
      null,
    );
  const failed = async () => {
    throw Error("network");
  };
  assert.equal(
    await model.pick(options, question, { fetchImpl: failed }),
    null,
  );
});

test("a request with two parts answers the first and hands on the rest", async () => {
  const parts = split("open Settings then turn on Bluetooth");
  assert.deepEqual(parts, ["open Settings", "turn on Bluetooth"]);
  const planned = plan("open Settings then turn on Bluetooth", settings.items, {
    platform: "win32",
  });
  assert.equal(planned.steps[0].action, "open");
  assert.equal(planned.rest, "turn on Bluetooth");
});

test("a split never cuts inside quotes or between two words of one name", () => {
  assert.equal(split('type "open and close" in the search box'), null);
  assert.equal(split("cut and paste"), null);
  assert.equal(split("Save as"), null);
  assert.deepEqual(split("click Save and then click Close"), [
    "click Save",
    "click Close",
  ]);
});

test("the rest of a compound request is run as a new request", async () => {
  const calls = { act: [], again: [] };
  const handled = await request("open Settings then turn on Bluetooth", {
    act: async (steps) => {
      calls.act.push(steps);
      return "Done";
    },
    again: (text) => calls.again.push(text),
    epoch: () => 1,
    finish: () => {},
    map: async () => settings.items,
    platform: "win32",
    token: 1,
    tr: (text) => text,
  });
  assert.equal(handled, true);
  assert.equal(calls.act[0][0].action, "open");
  assert.deepEqual(calls.again, ["turn on Bluetooth"]);
});

test("typing that names a box never becomes one raw type step", () => {
  const items = [
    {
      name: "Text editor",
      role: "edit",
      x: 500,
      y: 500,
      target: { window: "a".repeat(64), control: { id: "b".repeat(64) } },
    },
  ];
  const found = plan('type "hello there" in the Text editor', items, {
    platform: "win32",
  });
  assert.deepEqual(
    found.steps.map((step) => step.action),
    ["click", "type"],
  );
  assert.equal(found.steps[1].text, "hello there");
  // No box by that name: the model decides, and nothing is typed blindly.
  const missing = plan('type "hello there" in the Notes box', [], {
    platform: "win32",
  });
  assert.equal(missing, null);
});

test("his own folder, in his own words, opens with no model call and no screen", async () => {
  const run = require("../app/cascade/run");
  const profile = {
    folders: [
      { name: "Videos", path: "C:\\Users\\Mazen\\Videos", aliases: [] },
    ],
    programs: [],
  };
  const opened = [];
  let read = 0;
  const handled = await run.request("افتح فيديو النهاردة", {
    act: async (steps) => opened.push(...steps),
    app: "Explorer",
    map: async () => {
      read++;
      return [];
    },
    profile,
    finish: () => {},
  });
  assert.equal(handled, true, "the rule answered it");
  assert.deepEqual(opened, [
    { action: "open", text: "C:\\Users\\Mazen\\Videos" },
  ]);
  assert.equal(read, 0, "the screen was never read for this");
  // A request that is not about opening his work is left to everything else.
  const other = await run.request("جهز فيديو النهاردة", {
    act: async () => assert.fail("nothing should be pressed"),
    map: async () => [],
    profile,
    finish: () => {},
  });
  assert.equal(other, false);
});
