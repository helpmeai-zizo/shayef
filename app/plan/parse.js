// A plan is a list of steps decided once, so it has to be checked as strictly
// as a single step: an unknown action, a missing target or a step that cannot
// say what it expects is rejected before anything runs.
const { validate } = require("../commands");

const allowed = new Set([
  "open",
  "click",
  "press",
  "type",
  "scroll",
  "wait",
  "copy_region",
  "record",
  "label",
  "box",
  "line",
  "move",
]);

// What a step is expected to leave behind. The app checks this itself, with no
// model, so a plan that lies about its own progress stops where it lied.
function parseExpect(value) {
  if (value == null) return undefined;
  if (typeof value !== "object") throw Error("Invalid expectation");
  const { control, appears, title } = value;
  const out = {};
  if (typeof control === "string" && control.trim())
    out.control = control.trim().slice(0, 96);
  if (typeof appears === "boolean") out.appears = appears;
  if (typeof title === "string" && title.trim())
    out.title = title.trim().slice(0, 96);
  if (!out.control && !out.title) throw Error("Invalid expectation");
  return out;
}

function parseStep(value) {
  if (!value || typeof value !== "object") throw Error("Invalid step");
  const { action, target, text, expect, reground } = value;
  if (typeof action !== "string" || !allowed.has(action))
    throw Error("Unsupported action");
  const step = { action };
  if (target != null) {
    if (typeof target !== "string" || !target.trim())
      throw Error("Invalid target");
    step.target = target.trim().slice(0, 160);
  }
  if (text != null) {
    if (typeof text !== "string") throw Error("Invalid text");
    step.text = text.slice(0, 5000);
  }
  if (reground != null) {
    if (typeof reground !== "boolean") throw Error("Invalid reground");
    step.reground = reground;
  }
  const wanted = parseExpect(expect);
  if (wanted) step.expect = wanted;
  // A click must name what it presses, unless it says the target cannot be
  // known until an earlier step has run. Typing may name a box or, with none,
  // go to whatever the step before it focused.
  if (step.action === "click" && !step.target && !step.reground)
    throw Error("A click must name the control it presses");
  if (step.action === "type" && typeof step.text !== "string")
    throw Error("Typing needs text");
  return step;
}

function parse(value) {
  const plan = typeof value === "string" ? JSON.parse(value) : value;
  const steps = Array.isArray(plan) ? plan : plan?.steps;
  if (!Array.isArray(steps) || !steps.length) throw Error("No steps");
  if (steps.length > 12) throw Error("Too many steps");
  const parsed = steps.map(parseStep);
  // The steps the app already knows how to carry out are checked by the same
  // code a model's steps go through.
  const known = parsed
    .filter((step) => ["open", "press", "type", "scroll"].includes(step.action))
    .map((step) => ({
      action: step.action,
      text: step.text || step.target || "",
    }));
  if (known.length) validate(known);
  return {
    steps: parsed,
    note: typeof plan?.note === "string" ? plan.note : "",
  };
}

module.exports = { allowed, parse, parseExpect, parseStep };
