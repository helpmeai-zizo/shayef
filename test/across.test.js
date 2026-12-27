const test = require("node:test");
const assert = require("node:assert/strict");
const { differentScripts, resolveAcross } = require("../app/controls/across");
const { controlMap } = require("../app/controls/map");

const bounds = { x: 0, y: 0, width: 1200, height: 800 };
const view = (...controls) => ({ window: "w", controls });
const button = (name, x, y) => ({
  id: name,
  role: "button",
  name,
  x,
  y,
  width: 100,
  height: 40,
});
const items = controlMap(
  view(button("YouTube", 100, 100), button("Facebook", 550, 380)),
  bounds,
);

test("only two different scripts count as incomparable", () => {
  assert.equal(differentScripts("علامة اليوتيوب", "YouTube"), true);
  assert.equal(differentScripts("YouTube", "YouTube"), false);
  assert.equal(differentScripts("اليوتيوب", "فيسبوك"), false);
  assert.equal(differentScripts("", "YouTube"), false);
});

test("an Arabic request resolves to the Latin control the question chose", async () => {
  const asked = [];
  const step = { action: "click", x: 500, y: 500, text: "علامة اليوتيوب" };
  // The point is on Facebook; the question says the person means YouTube.
  const asker = async (question) => {
    asked.push(question);
    const row = question.controls.find(([, , name]) => name === "YouTube");
    return { ref: row?.[0] ?? null };
  };
  const resolved = await resolveAcross({ step, items, asker, app: "Browser" });
  assert.equal(resolved.text, "YouTube");
  assert.equal(resolved.across, true);
  assert.notEqual(resolved.x, step.x, "it moves to the control it chose");
  assert.equal(asked.length, 1);
  assert.ok(asked[0].controls.length >= 2);
  // Nothing but words goes to the question.
  assert.deepEqual(Object.keys(asked[0]).sort(), [
    "app",
    "controls",
    "route",
    "target",
  ]);
});

test("an answer that names nothing presses nothing", async () => {
  const step = { action: "click", x: 500, y: 500, text: "علامة اليوتيوب" };
  await assert.rejects(
    resolveAcross({ step, items, asker: async () => ({ ref: null }) }),
    /not the control you named/,
  );
  // A question that fails is the same as no answer.
  await assert.rejects(
    resolveAcross({
      step,
      items,
      asker: async () => {
        throw Error("offline");
      },
    }),
    /not the control you named/,
  );
});

test("comparable names and missing askers keep today's behaviour", async () => {
  const latin = { action: "click", x: 500, y: 500, text: "Facebook" };
  assert.equal(
    await resolveAcross({ step: latin, items, asker: assert.fail }),
    latin,
    "two Latin names are compared where they always were",
  );
  const arabic = { action: "click", x: 500, y: 500, text: "علامة اليوتيوب" };
  assert.equal(
    await resolveAcross({ step: arabic, items, asker: undefined }),
    arabic,
    "with no connection to ask, nothing changes",
  );
});
