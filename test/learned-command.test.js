// What he types to see what the app has learned, and to forget it.
const test = require("node:test");
const assert = require("node:assert/strict");
const learned = require("../app/learned");
const cache = require("../app/plan/cache");

const tr = (text, values = {}) =>
  text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? "");

test("his words and English both open the list", () => {
  for (const said of [
    "learned plans",
    "what have you learned",
    "الخطط",
    "الخطط اللي اتعلمتها",
  ])
    assert.deepEqual(learned.command(said), { action: "review" }, said);
  for (const said of ["open settings", "forget", "انسى"])
    assert.equal(learned.command(said), null);
});

test("forgetting takes a number in either set of digits, or all of them", () => {
  assert.deepEqual(learned.command("forget 2"), { action: "forget", which: 2 });
  assert.deepEqual(learned.command("انسى ٢"), { action: "forget", which: 2 });
  assert.deepEqual(learned.command("انسى الكل"), {
    action: "forget",
    all: true,
  });
  assert.deepEqual(learned.command("forget all"), {
    action: "forget",
    all: true,
  });
  assert.equal(learned.command("forget the second one"), null);
  assert.equal(learned.command("forget 1234"), null);
});

test("the list reads in his order, with the app and his own words", () => {
  const entries = [
    [
      cache.key("جهز فيديو النهاردة", { app: "Explorer", title: "Daily" }),
      // A plan saved by this build keeps the sentence he said, because the key
      // is folded and a list of his own sentences must not be.
      { steps: [1, 2], request: "جهز فيديو النهاردة" },
    ],
    // An older entry has no sentence in it, and the key still holds his words
    // exactly as he typed them, so that is what the list shows.
    [cache.key("افتح بريمير", { app: "", title: "" }), { steps: [1] }],
  ];
  const rows = learned.rows(entries);
  assert.deepEqual(rows, [
    { app: "Explorer", request: "جهز فيديو النهاردة", steps: 2 },
    { app: "", request: "افتح بريمير", steps: 1 },
  ]);
  const said = learned.reply(entries, tr);
  assert.match(said, /What I have learned/);
  assert.match(said, /1\. Explorer: جهز فيديو النهاردة/);
  assert.match(said, /2\. This computer: افتح بريمير/);
  assert.match(said, /forget 2/);
});

test("nothing learned says so instead of showing an empty list", () => {
  const said = learned.reply([], tr);
  assert.match(said, /Nothing learned yet/);
  assert.doesNotMatch(said, /What I have learned/);
});

test("forgetting by key leaves the rest alone", () => {
  const store = cache.create();
  store.set(
    "a",
    { app: "Explorer", title: "" },
    { steps: [{ action: "wait" }] },
  );
  store.set(
    "b",
    { app: "Notepad", title: "" },
    { steps: [{ action: "wait" }] },
  );
  const entries = store.entries();
  assert.equal(entries.length, 2);
  store.forgetKey(entries[0][0]);
  assert.equal(store.size(), 1);
  assert.equal(store.get("b", { app: "Notepad", title: "" }) !== null, true);
  assert.equal(store.get("a", { app: "Explorer", title: "" }), null);
});
