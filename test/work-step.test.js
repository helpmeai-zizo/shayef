// The setup screen for his work, without a desktop: the same source the window
// runs, with a page that records what it was handed.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");

function node(tag, props = {}, value) {
  const made = {
    tag,
    props,
    value: props.value ?? "",
    children: [],
    focus() {
      made.focused = true;
    },
    select() {
      made.selected = true;
    },
    replaceChildren(...items) {
      made.children = items;
    },
    querySelector: () => node("h1"),
    classList: { toggle() {}, add() {}, remove() {} },
    style: {},
    getBoundingClientRect: () => ({ top: 0 }),
    append() {},
  };
  if (value !== undefined) made.textContent = value;
  return made;
}

function render({ profile = { folders: [], programs: [] }, pick = () => "" }) {
  const made = [];
  const changes = [];
  const steps = [];
  const page = node("main");
  const context = {
    heading: "",
    made,
    changes,
    steps,
    document: {
      getElementById: () => page,
      createElementNS: () => node("svg"),
    },
    window: { addEventListener() {} },
    Sky: class {
      climb() {}
    },
    // Loaded by the page before setup.js in the window.
    setPlatform() {},
    setUiLanguage() {},
    draw: () => node("svg"),
    tr: (text, values = {}) =>
      text.replace(/\{(\w+)\}/g, (_, name) => values[name]),
    reason: (error) => error.message,
    words: (title, detail) => node("span", {}, [title, detail]),
    round: () => node("button"),
    h(tag, props, value) {
      const one = node(tag, props || {}, value);
      made.push(one);
      if (String(tag).startsWith("h1.")) context.heading = value;
      if (tag === "input.field") context.field = one;
      if (props?.onclick) one.onclick = props.onclick;
      return one;
    },
    btn(kind, textContent, onclick, props) {
      const one = node("button", props || {}, textContent);
      one.onclick = onclick;
      made.push(one);
      if (props?.id === "next") context.next = one;
      return one;
    },
    sky: {
      on() {},
      send(...args) {
        steps.push(args);
      },
      async invoke(name, ...args) {
        if (name === "settings")
          return { platform: "win32", onboarded: false, profile };
        if (name === "setup" && args[0] === "begin") return { step: "work" };
        if (name === "folder") return pick(args[0]);
        if (name === "profile") {
          changes.push(args[0]);
          return profile.add
            ? args[0].remove
              ? { folders: [], programs: [] }
              : { folders: [], programs: [] }
            : { folders: [], programs: [] };
        }
        return null;
      },
    },
  };
  runInNewContext(
    readFileSync(require.resolve("../app/setup.js"), "utf8"),
    context,
  );
  return { context, made, changes, steps, page };
}

const settle = () => new Promise((done) => setTimeout(done, 20));

test("the work screen asks in his words and offers both kinds", async () => {
  const { context, made } = render({});
  await settle();
  assert.equal(context.heading, "Where is your work?");
  const labels = made.map((one) => one.textContent).filter(Boolean);
  assert.ok(labels.includes("Add a folder"), labels.join(" | "));
  assert.ok(labels.includes("Add a program"));
  assert.ok(labels.includes("Skip"));
  // Nothing saved yet, and the screen says so instead of showing nothing.
  assert.ok(labels.includes("Nothing here yet."));
});

test("a folder he picks is saved under the name he gives it", async () => {
  const picked = [];
  const { context, changes, made } = render({
    pick: (kind) => {
      picked.push(kind);
      return "C:\\Users\\Mazen\\Videos\\Daily";
    },
  });
  await settle();
  assert.equal(context.next.textContent, "Add a folder");
  await context.next.onclick();
  assert.deepEqual(picked, ["folder"]);
  // The name is asked for with the last part of the path already in the field.
  assert.equal(context.heading, "What do you call it?");
  assert.equal(context.field.value, "Daily");
  context.field.value = "النهاردة";
  await context.next.onclick();
  assert.equal(changes.length, 1);
  // The change crosses from the page's own context into this one, so it is
  // compared as data, not by prototype.
  assert.deepEqual(JSON.parse(JSON.stringify(changes[0])), {
    kind: "folder",
    path: "C:\\Users\\Mazen\\Videos\\Daily",
    name: "النهاردة",
  });
  // Back on the screen that lists his work.
  assert.equal(context.heading, "Where is your work?");
  assert.ok(made.length);
});

test("cancelling the picker saves nothing, and skipping leaves the profile empty", async () => {
  const { context, changes, steps } = render({ pick: () => "" });
  await settle();
  await context.next.onclick();
  assert.deepEqual(changes, []);
  assert.equal(context.heading, "Where is your work?");
  // Skip moves setup on to the next screen without touching the profile.
  const skip = context.made.find((one) => one.textContent === "Skip");
  // Skipping moves setup on; the next screen needs the rest of a real
  // preferences file, which this page is not, so only the step is checked.
  try {
    skip.onclick();
  } catch {}
  assert.deepEqual(changes, []);
  assert.ok(
    steps.some(([name, step]) => name === "step" && step === "shortcut"),
  );
});
