const test = require("node:test");
const assert = require("node:assert/strict");
const { translate } = require("../app/i18n");

const LRI = "\u2066";
const PDI = "\u2069";

test("Arabic keeps its shape around a Latin name", () => {
  const out = translate(
    "ar",
    "Encrypted on {computer}. Only ever sent to {service}, never to Opensky.",
    { computer: "الجهاز ده", service: "Google" },
  );
  assert.ok(out.includes(LRI + "Google" + PDI), out);
});

test("a Latin name the Arabic keeps is isolated inside the sentence", () => {
  const out = translate("ar", "Try a command like “scroll down” first.");
  assert.ok(out.includes(LRI + "scroll" + PDI), out);
  assert.ok(out.includes(LRI + "down" + PDI), out);
});

test("a Latin run filled in at runtime is isolated too", () => {
  const out = translate("ar", "Press {keys} together.", {
    keys: "Ctrl + Space",
  });
  assert.ok(out.includes(LRI + "Ctrl" + PDI), out);
  assert.ok(out.includes(LRI + "Space" + PDI), out);
});

test("Arabic with no Latin run is left exactly as written", () => {
  assert.equal(translate("ar", "Allow"), "سماح");
});

test("English and the Chinese tables gain no marks", () => {
  assert.equal(translate("en", "Allow"), "Allow");
  assert.equal(translate("ko", "Stop"), "중지");
  assert.ok(!translate("zh-Hans", "Allow").includes(LRI));
});
