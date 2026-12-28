// What a closed lid does, read from Windows' own power settings and never
// changed. The app cannot keep a laptop awake with the lid shut, so it says so
// once and leaves the setting to the person.
const test = require("node:test");
const assert = require("node:assert/strict");
const lid = require("../app/lid");
const { translate } = require("../app/i18n");

const block = (ac, dc) =>
  [
    "Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)",
    "  Subgroup GUID: 4f971e89-eebd-4455-a8de-9e59040e7347  (Power buttons and lid)",
    "    Power Setting GUID: 5ca83367-6e45-459f-a27b-476b1d01c936  (Lid close action)",
    "      Possible Setting Index: 000",
    "      Possible Setting Friendly Name: Do nothing",
    "    Current AC Power Setting Index: 0x0000000" + ac,
    "    Current DC Power Setting Index: 0x0000000" + dc,
  ].join("\n");

test("a lid that sleeps is read from the two indices, whatever the language", () => {
  assert.deepEqual(lid.read(block(1, 2)), { ac: 1, dc: 2 });
  assert.deepEqual(lid.read(block(0, 0)), { ac: 0, dc: 0 });
  // The same output on a translated Windows: the labels change, the values do
  // not, so the two hex indices are what is read.
  assert.deepEqual(
    lid.read("  مؤشر إعداد الطاقة الحالي: 0x00000003\n  آخر: 0x00000001"),
    {
      ac: 3,
      dc: 1,
    },
  );
  // Nothing usable: no guess, and nothing is said to the person.
  assert.equal(lid.read(""), null);
  assert.equal(lid.read("no indices here"), null);
});

test("only a setting that would stop the task is worth telling him about", () => {
  assert.equal(lid.stops({ ac: 1, dc: 1 }), true);
  // Plugged in and set to do nothing, on battery it sleeps: still worth saying.
  assert.equal(lid.stops({ ac: 0, dc: 1 }), true);
  assert.equal(lid.stops({ ac: 0, dc: 0 }), false);
  assert.equal(lid.stops(null), false);
});

test("the sentence says what happens and where the setting is, in his words", () => {
  const said = translate(
    "ar",
    "Closing the lid stops a task on this machine, because Windows is set to sleep when the lid closes. If you want a task to keep going, set “When I close the lid” to “Do nothing” in Windows power settings. Shayef won’t change it for you.",
  );
  assert.match(said, /الغطا/);
  assert.match(said, /ويندوز/);
});
