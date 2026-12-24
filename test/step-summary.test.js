const test = require("node:test");
const assert = require("node:assert/strict");
const {
  record,
  render,
  summary,
  said,
  trying,
} = require("../app/step-summary");

test("the summary lists what ran, in order, in plain Arabic", () => {
  const log = [];
  record(log, [{ action: "open", app: "Canva" }], "done");
  record(log, [{ action: "type", text: "تصميم" }], "done");
  const text = render(log);
  assert.equal(text, "ده اللي عملته:\n- فتحت Canva\n- كتبت «تصميم»");
});

test("a step that failed and was then done another way reads as a workaround", () => {
  const log = [];
  record(log, [{ action: "open", app: "Canva" }], "failed");
  record(log, [{ action: "click", text: "Canva" }], "done");
  const text = render(log);
  assert.match(text, /جربت أكتر من طريق/);
  assert.match(text, /جرّبت أفتح Canva، ما نفعش، وعملتها بطريقة تانية/);
  assert.doesNotMatch(text, /ما نفعش\n/);
});

test("a failure with nothing after it is reported plainly as a failure", () => {
  const log = [];
  record(log, [{ action: "open", app: "Canva" }], "failed");
  assert.equal(render(log), "ده اللي عملته:\n- جرّبت أفتح Canva، ما نفعش");
});

test("marking, pointing and empty steps say nothing", () => {
  const log = [];
  record(log, [{ action: "move", x: 1, y: 2 }], "done");
  record(log, [{ action: "label", text: "Red" }], "done");
  record(log, [], "done");
  assert.equal(render(log), "");
  assert.equal(summary(log), "");
});

test("Latin names are isolated inside the Arabic summary", () => {
  const log = [];
  record(log, [{ action: "open", app: "Visual Studio Code" }], "done");
  assert.match(
    summary(log),
    /\u2066Visual\u2069 \u2066Studio\u2069 \u2066Code\u2069/,
  );
});

test("each action has one spoken form and one attempted form", () => {
  assert.equal(said({ action: "click", text: "حفظ" }), "دوست على «حفظ»");
  assert.equal(trying({ action: "click", text: "حفظ" }), "أدوس على «حفظ»");
  assert.equal(said({ action: "press", text: "primary+c" }), "دوست primary+c");
  assert.equal(said({ action: "unknown" }), "");
});

test("the wall sentence names what he tried and says he is trying another way", () => {
  const { wall } = require("../app/step-summary");
  assert.equal(
    wall([{ action: "open", app: "Canva" }], Error("Canva is not open.")),
    "مش قادر أفتح \u2066Canva\u2069، بجرب طريق تاني.",
  );
  assert.equal(
    wall([], Error("Canva is not open.")),
    "حصلت مشكلة: \u2066Canva\u2069 \u2066is\u2069 \u2066not\u2069 \u2066open\u2069.، بجرب طريق تاني.",
  );
  assert.equal(wall([{ action: "move" }], Error("")), "بجرب طريق تاني.");
});
