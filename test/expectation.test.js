const test = require("node:test");
const assert = require("node:assert/strict");
const { verdict } = require("../app/controls/expectation");
const { validate } = require("../app/commands");

test("an expectation is checked against the window, not against the model", () => {
  assert.equal(
    verdict(["Save", "Cancel"], [{ control: "Save", appears: true }]),
    'Checked: "Save" appeared.',
  );
  assert.equal(
    verdict(["Save", "Cancel"], [{ control: "Name", appears: true }]),
    'Checked: "Name" did not appear. The window shows: Save, Cancel.',
  );
  assert.equal(
    verdict(["Save"], [{ control: "Saving", appears: false }]),
    'Checked: "Saving" is gone.',
  );
  assert.equal(
    verdict(["Save"], [{ control: "Save", appears: false }]),
    'Checked: "Save" is still there.',
  );
  // No list at all is said plainly rather than counted as a pass.
  assert.equal(
    verdict(null, [{ control: "Save", appears: true }]),
    'Could not check "Save": no control list.',
  );
  assert.equal(verdict(["Save"], []), "");
  assert.equal(verdict(["Save"], null), "");
});

test("a malformed expectation is refused before anything runs", () => {
  const click = { action: "click", effect: "none", x: 10, y: 10 };
  assert.deepEqual(
    validate([{ ...click, expect: { control: "Save", appears: true } }]).length,
    1,
  );
  for (const expect of [
    { control: "", appears: true },
    { control: "Save" },
    { control: "Save", appears: "yes" },
    { control: "x".repeat(65), appears: true },
    { control: "Save", appears: true, other: 1 },
  ])
    assert.throws(
      () => validate([{ ...click, expect }]),
      /Invalid expectation/,
    );
});
