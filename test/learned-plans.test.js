// A plan he has run once is kept across a restart: the same request in the
// same app and window costs no model call the second time, and a plan that was
// dropped does not come back from the file.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cache = require("../app/plan/cache");

const store = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shayef-learned-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "learned.json");
  return {
    file,
    open: () =>
      cache.create({
        load: () =>
          fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [],
        save: (entries) =>
          fs.writeFileSync(file, JSON.stringify(entries), { mode: 0o600 }),
      }),
  };
};

const plan = (name) => ({ steps: [{ action: "click", target: name }] });

test("a plan learned once is there after a restart, with no model call", (t) => {
  const { open, file } = store(t);
  const first = open();
  first.set(
    "جهز فيديو النهاردة",
    { app: "Explorer", title: "Daily" },
    plan("Daily"),
  );
  assert.ok(fs.existsSync(file));
  // The process that learned it goes away.
  const second = open();
  const found = second.get("جهز فيديو النهاردة", {
    app: "Explorer",
    title: "Daily",
  });
  assert.ok(found, "the learned plan did not survive the restart");
  assert.equal(found.steps[0].target, "Daily");
});

test("the same words in another app or window are not that plan", (t) => {
  const { open } = store(t);
  open().set(
    "open settings",
    { app: "Explorer", title: "Daily" },
    plan("Settings"),
  );
  const second = open();
  assert.equal(
    second.get("open settings", { app: "Notepad", title: "" }),
    null,
  );
  assert.equal(
    second.get("open settings", { app: "Explorer", title: "Work" }),
    null,
  );
  assert.ok(second.get("open settings", { app: "Explorer", title: "Daily" }));
});

test("forgetting a plan removes it from the file too", (t) => {
  const { open, file } = store(t);
  const first = open();
  first.set("open settings", { app: "Explorer", title: "" }, plan("Settings"));
  first.drop("open settings", { app: "Explorer", title: "" });
  assert.equal(
    open().get("open settings", { app: "Explorer", title: "" }),
    null,
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), []);
});

test("a broken or empty file is nothing learned, not a crash", (t) => {
  const { open, file } = store(t);
  fs.writeFileSync(file, "not json");
  const made = open();
  assert.equal(made.size(), 0);
  fs.writeFileSync(
    file,
    JSON.stringify([
      ["k", { steps: [] }],
      [3, plan("x")],
    ]),
  );
  assert.equal(open().size(), 0);
});

test("the file is read on first use, not when the cache is made", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shayef-late-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "learned.json");
  let where = "";
  // Where the file lives is only known after the cache exists, which is how the
  // app itself sets it up.
  const made = cache.create({
    load: () => (where ? JSON.parse(fs.readFileSync(where, "utf8")) : []),
    save: () => {},
  });
  fs.writeFileSync(
    file,
    JSON.stringify([
      ["Explorer\u0000Daily\u0000جهز فيديو النهاردة", plan("Daily")],
    ]),
  );
  where = file;
  assert.ok(
    made.get("جهز فيديو النهاردة", { app: "Explorer", title: "Daily" }),
  );
});

test("the same request in another spelling, or with a please, costs nothing", () => {
  const cache = require("../app/plan/cache").create();
  const where = { app: "Premiere", title: "" };
  cache.set("جهّز فيديو النهاردة من فضلك", where, {
    steps: [{ action: "click", target: "Export" }],
  });
  // Diacritics, ة or ه, and the polite words a person adds when repeating
  // themselves: the same request, so the same answer, with no model call.
  for (const again of [
    "جهز فيديو النهارده",
    "جهز فيديو النهاردة",
    "جهز فيديو النهاردة please",
  ])
    assert.ok(cache.get(again, where), again);
  // A different request must never replay it.
  assert.equal(cache.get("جهز صور النهاردة", where), null);
  assert.equal(cache.get("جهز فيديو بكرة", where), null);
  // And the list he reads shows his own sentence, not the normalized key.
  const [, plan] = cache.entries()[0];
  assert.equal(plan.request, "جهّز فيديو النهاردة من فضلك");
});

test("what an older build taught it is still found after the update", () => {
  const made = cache.create({
    load: () => [
      // Exactly how the build before this one stored it: his words as typed.
      [
        "Premiere\u0000\u0000جهز فيديو النهاردة",
        { steps: [{ action: "click" }] },
      ],
    ],
  });
  // The same sentence he typed before is still found: the old key is looked up
  // as it was stored. A different spelling of it is not, because the old entry
  // has nothing to match it against; that is one repeat, once, and after that
  // it is saved the new way.
  assert.ok(
    made.get("جهز فيديو النهاردة", { app: "Premiere", title: "" }),
    "the old key is still looked up",
  );
  // Saving it again writes one entry, under the new key, not two.
  made.set(
    "جهز فيديو النهاردة",
    { app: "Premiere", title: "" },
    {
      steps: [{ action: "click" }],
    },
  );
  assert.equal(made.size(), 1);
  // Now the new spelling finds it, because it is stored the new way.
  assert.ok(made.get("جهز فيديو النهارده", { app: "Premiere", title: "" }));
});
