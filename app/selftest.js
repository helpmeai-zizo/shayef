// One click, one harmless request, and an honest card. This is the check a
// person can run on their own machine: it opens a window it controls, asks the
// cascade to press a control in it, presses it, and looks at the window again.
// It reports what happened in the numbers it measured, and it says plainly when
// the screen did not change, because a build that claims a click it did not see
// is worse than one that admits it.
const { decide } = require("./cascade");

// A menu item in a window we opened ourselves: pressing it opens a menu, which
// is a visible change and cannot lose anybody's work. Nothing is typed.
const request = "click Edit";

async function run({
  open,
  close,
  map,
  press,
  click,
  wait,
  now = () => Date.now(),
}) {
  const started = now();
  const report = {
    request,
    app: "Notepad",
    steps: 0,
    modelCalls: 0,
    ms: 0,
    changed: false,
    what: "",
    why: "",
  };
  let opened = false;
  try {
    opened = await open();
    if (!opened) {
      report.why = "Could not open Notepad to try it in.";
      return report;
    }
    await wait(1200);
    const before = await map();
    if (!before.length) {
      report.why = "Windows showed no controls in the window.";
      return report;
    }
    const decided = await decide(request, { app: "Notepad", items: before });
    report.ms = Math.round((now() - started) * 10) / 10;
    if (decided.handoff) {
      report.why =
        decided.handoff === "look"
          ? "It could not find the control in the window."
          : "It left this one to the model.";
      return report;
    }
    report.steps = decided.steps.length;
    report.modelCalls = decided.roundTrips || 0;
    const item = decided.item;
    const control = item?.target?.control;
    if (!control) {
      report.why = "It found a control but not where it is.";
      return report;
    }
    // Press the control itself when Windows lets us, otherwise click its
    // middle. Either way the point is the control, not a guess.
    const middle = {
      x: Math.floor(control.x + control.width / 2),
      y: Math.floor(control.y + control.height / 2),
    };
    const pressed = await press({ window: item.target.window, control });
    if (pressed !== true) {
      await click(middle);
      await wait(200);
      await click(middle);
    }
    await wait(400);
    const after = await map();
    report.changed = signature(after) !== signature(before);
    report.what = `Pressed “${item.name}” in Notepad.`;
    if (!report.changed)
      report.why =
        "The click was sent, and the window looked the same afterwards. On a machine where the app cannot send input, that is the cause.";
    return report;
  } catch (error) {
    report.why = "It stopped: " + String(error?.message || error).slice(0, 80);
    return report;
  } finally {
    if (opened) await close().catch(() => {});
  }
}

function signature(items) {
  return (items || [])
    .slice(0, 40)
    .map((item) => item.role + ":" + item.name)
    .sort()
    .join("|");
}

// The card, in words a person reads once. Never a claim it did not see.
function card(report) {
  const seconds = (report.ms / 1000).toFixed(2);
  const lines = [
    `It tried: ${report.what || report.request}`,
    `Steps: ${report.steps}`,
    `Times it asked the model: ${report.modelCalls}`,
    `Time: ${seconds} s`,
    report.changed
      ? "Did the screen change: yes, it saw the change."
      : "Did the screen change: no.",
  ];
  if (report.why) lines.push(report.why);
  return lines.join("\n");
}

module.exports = { card, request, run, signature };
