// The first-run profile, in his words: what he calls his folders and programs,
// and which of them a request is about.
const test = require("node:test");
const assert = require("node:assert/strict");
const profile = require("../app/profile");

const empty = { folders: [], programs: [] };
const day = {
  name: "فيديوهات النهاردة",
  path: "C:\\Users\\Mazen\\Videos\\Daily",
  aliases: ["النهاردة", "اليومي"],
};
const premiere = {
  name: "Premiere",
  path: "C:\\Program Files\\Adobe\\Adobe Premiere Pro\\Adobe Premiere Pro.exe",
  aliases: ["بريمير", "المونتاج"],
};

test("his own words find his folder and his program", () => {
  let mine = profile.add(empty, "folder", day);
  mine = profile.add(mine, "program", premiere);
  const found = profile.resolve(mine, "جهز فيديو النهاردة");
  assert.equal(found.length, 1);
  assert.equal(found[0].path, day.path);
  assert.equal(found[0].kind, "folder");
  const montage = profile.resolve(mine, "افتح بريمير");
  assert.equal(montage.length, 1);
  assert.equal(montage[0].path, premiere.path);
});

test("the spelling he types does not have to match the one he saved", () => {
  let mine = profile.add(empty, "folder", {
    name: "ملفات العمل",
    path: "C:\\Work",
    aliases: ["شغل"],
  });
  mine = profile.add(mine, "folder", {
    name: "تقارير",
    path: "C:\\Reports",
    aliases: ["تقرير أسبوعي"],
  });
  // ه instead of ة, and no hamza.
  assert.equal(profile.resolve(mine, "افتح تقارير")[0].path, "C:\\Reports");
  assert.equal(
    profile.resolve(mine, "هات التقرير الاسبوعي")[0].path,
    "C:\\Reports",
  );
  assert.equal(profile.resolve(mine, "افتح الشغل")[0].path, "C:\\Work");
});

test("a common short word alone is not a match", () => {
  const mine = profile.add(empty, "folder", {
    name: "في",
    path: "C:\\Videos",
    aliases: ["فيديوهات"],
  });
  // «في» is a preposition in almost every sentence; only its own name counts.
  assert.deepEqual(profile.resolve(mine, "روح على المكتب"), []);
  assert.equal(profile.resolve(mine, "افتح في")[0].path, "C:\\Videos");
});

test("the longest word that appears in the request wins", () => {
  let mine = profile.add(empty, "folder", {
    name: "فيديو",
    path: "C:\\Videos",
  });
  mine = profile.add(mine, "folder", {
    name: "فيديوهات العمل",
    path: "C:\\Videos\\Work",
    aliases: ["فيديوهات العمل الطويلة"],
  });
  const found = profile.resolve(mine, "افتح فيديوهات العمل الطويلة");
  assert.equal(found[0].path, "C:\\Videos\\Work");
});

test("the planner reads a short list, and an empty profile adds nothing", () => {
  assert.equal(profile.describe(empty), "");
  let mine = profile.add(empty, "folder", day);
  mine = profile.add(mine, "program", premiere);
  const text = profile.describe(mine);
  const lines = text.split("\n");
  assert.equal(lines.length, 2);
  assert.match(
    lines[0],
    /folder «فيديوهات النهاردة» at C:\\Users\\Mazen\\Videos\\Daily/,
  );
  assert.match(lines[1], /program «Premiere» at .*Adobe Premiere Pro\.exe/);
  assert.match(lines[1], /بريمير/);
});

test("a path has to be somewhere the app can open", () => {
  assert.throws(() => profile.add(empty, "folder", { path: "Videos\\Daily" }), {
    message: "not-absolute",
  });
  assert.throws(() => profile.add(empty, "folder", { path: "" }), {
    message: "no-path",
  });
  // A trailing slash is not a different folder.
  const one = profile.add(empty, "folder", {
    name: "Work",
    path: "C:\\Work\\",
  });
  assert.equal(one.folders[0].path, "C:\\Work");
  const two = profile.add(one, "folder", { name: "Work", path: "C:\\Work" });
  assert.equal(two.folders.length, 1);
});

test("the newest answer replaces the old one and the list stays short", () => {
  let mine = profile.add(empty, "folder", { name: "قديم", path: "C:\\A" });
  mine = profile.add(mine, "folder", { name: "جديد", path: "C:\\A" });
  assert.equal(mine.folders.length, 1);
  assert.equal(mine.folders[0].name, "جديد");
  for (let i = 0; i < 40; i++)
    mine = profile.add(mine, "folder", {
      name: "f" + i,
      path: "C:\\F" + i,
    });
  assert.equal(mine.folders.length, profile.most.folders);
  // The newest is kept first, so the limit never drops what he just said.
  assert.equal(mine.folders[0].name, "f39");
  const cut = profile.remove(mine, "folder", "C:\\F39");
  assert.equal(cut.folders.length, profile.most.folders - 1);
  assert.equal(
    cut.folders.some((one) => one.path === "C:\\F39"),
    false,
  );
});

// The planner reads the profile as text: what he calls each thing, where it is,
// and which of them this request names. An empty profile changes nothing, so a
// fresh install plans exactly as it did before.
const { prompt } = require("../app/plan/plan");

test("the planner is told what he calls his work, and what this request means", () => {
  const plain = prompt("جهز فيديو النهاردة", { app: "Desktop", controls: [] });
  assert.doesNotMatch(plain, /His work/);
  assert.doesNotMatch(plain, /This request names/);

  const mine = profile.add(
    profile.add(empty, "folder", day),
    "program",
    premiere,
  );
  const asked = prompt("جهز فيديو النهاردة", {
    app: "Desktop",
    controls: [],
    profile: mine,
  });
  assert.match(asked, /His work, in his own words/);
  assert.match(
    asked,
    /folder «فيديوهات النهاردة» at C:\\Users\\Mazen\\Videos\\Daily/,
  );
  assert.match(asked, /program «Premiere» at/);
  // The request named one of them, and only that one is spelled out as the
  // subject of this request.
  assert.match(
    asked,
    /This request names: folder «فيديوهات النهاردة» at C:\\Users\\Mazen\\Videos\\Daily/,
  );
  assert.doesNotMatch(asked, /This request names:.*Premiere/);

  const other = prompt("افتح بريمير", {
    app: "Desktop",
    controls: [],
    profile: mine,
  });
  assert.match(other, /This request names: program «Premiere» at/);
});

test("an empty profile leaves the planner's prompt as it was", () => {
  const before = prompt("scroll down", { app: "Notepad", controls: [] });
  const withEmpty = prompt("scroll down", {
    app: "Notepad",
    controls: [],
    profile: empty,
  });
  assert.equal(withEmpty, before);
});

test("a request in his words reaches the model with his own folder", async () => {
  const brain = require("../app/plan");
  const cache = require("../app/plan/cache");
  const bench = require("../scripts/plan-bench");
  const mine = profile.add(
    profile.add(empty, "folder", day),
    "program",
    premiere,
  );
  let sent = "";
  const told = await brain.request("جهز فيديو النهاردة", {
    act: async () => {},
    app: "Desktop",
    complete: async (text) => {
      sent = text;
      return JSON.stringify(bench.answer);
    },
    finish: () => {},
    map: async () => bench.notepad.items,
    profile: mine,
    store: cache.create(),
  });
  assert.equal(told, true);
  assert.match(
    sent,
    /folder «فيديوهات النهاردة» at C:\\Users\\Mazen\\Videos\\Daily/,
  );
  assert.match(sent, /This request names: folder «فيديوهات النهاردة»/);
});

test("a request in Arabic finds the folder the machine names in English", () => {
  let mine = profile.add(empty, "folder", {
    name: "Videos",
    path: "C:\\Users\\Mazen\\Videos",
  });
  mine = profile.add(mine, "folder", {
    name: "Reports",
    path: "C:\\Reports",
  });
  // «فيديو» and «Videos» are the same work, and so are «صور» and «Pictures».
  assert.equal(
    profile.resolve(mine, "جهز فيديو النهاردة")[0].path,
    "C:\\Users\\Mazen\\Videos",
  );
  const pictures = profile.add(empty, "folder", {
    name: "Pictures",
    path: "C:\\Users\\Mazen\\Pictures",
  });
  assert.equal(
    profile.resolve(pictures, "رتّب الصور")[0].path,
    "C:\\Users\\Mazen\\Pictures",
  );
  // A request about nothing he saved finds nothing, and adds no guess.
  assert.deepEqual(profile.resolve(mine, "افتح الإعدادات"), []);
});

test("a name he actually said beats another folder of the same kind of work", () => {
  let mine = profile.add(empty, "folder", {
    name: "Videos",
    path: "C:\\Videos",
  });
  mine = profile.add(mine, "folder", {
    name: "فيديوهات النهاردة",
    path: "C:\\Users\\Mazen\\Videos\\Daily",
  });
  // Both are the same kind of work, and he said one of them by name.
  assert.equal(
    profile.resolve(mine, "افتح فيديوهات النهاردة")[0].path,
    "C:\\Users\\Mazen\\Videos\\Daily",
  );
  // Saying only the kind of work still finds both, so the planner can choose
  // from the whole list rather than from one guess.
  assert.equal(profile.resolve(mine, "جهز فيديو").length, 2);
});
