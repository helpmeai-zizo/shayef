// One model call decides the whole request: an ordered list of steps, each with
// the control it acts on and what it expects to see afterwards. After that the
// app runs the list without asking again, which is the difference between one
// round trip and one per step.
const { parse } = require("./parse");
const { describe, resolve } = require("../profile");

const instructions = [
  "You plan a short sequence of steps for a Windows desktop, then the app runs them without asking you again.",
  'Answer with JSON only: {"steps":[{"action":"...","target":"...","text":"...","expect":{"control":"...","appears":true},"reground":false}]}',
  "Actions: open (target is an app or folder name), click (target is a control name from the list), type (text, plus target when a box is named), press (text is a key or chord), scroll (text is up or down), wait.",
  "A step's expect is checked by the app itself: name a control that should appear or disappear, or a window title fragment.",
  'When a step acts on something that cannot exist yet, set "reground": true and name it in target so the app can find it after the earlier steps ran.',
  "Never invent a control that is not in the list. Never plan more than 8 steps. Never explain.",
].join(" ");

function prompt(task, { app = "", controls = [], profile } = {}) {
  // Either rows from a model question or the app's own control list; both are
  // reduced to a reference, a role and a name, which is all a plan needs.
  const rows = controls.slice(0, 60).map((control, index) => {
    if (Array.isArray(control)) return control;
    return [
      "r" + (index + 1),
      String(control?.role || ""),
      String(control?.name || "").slice(0, 96),
    ];
  });
  // What he told us about his own work on the first run, and which of it this
  // request names. A request in his words then opens his real folder or
  // program, instead of a name the model has to guess at.
  const work = profile ? describe(profile) : "";
  const about = profile ? resolve(profile, task).slice(0, 3) : [];
  return [
    instructions,
    ...(work
      ? [
          "His work, in his own words. When a request is about one of these, open its exact path; never guess another:",
          work,
        ]
      : []),
    ...(about.length
      ? [
          "This request names: " +
            about
              .map((one) => `${one.kind} «${one.name}» at ${one.path}`)
              .join("; "),
        ]
      : []),
    `App in front: ${String(app).slice(0, 96)}`,
    `Request: ${String(task).slice(0, 400)}`,
    "Controls: " + JSON.stringify(rows),
  ].join("\n");
}

// The plan, or nothing. Nothing means the caller asks the model the old way,
// with the picture, so a planner that fails is never slower than today.
async function plan(task, screen, { ask, modelCalls = 0 } = {}) {
  const { planned } = await attempt(task, screen, { ask, modelCalls });
  return planned;
}

// The same, with the raw answer and the reason it was refused. A log of those
// two is what tells a wrong plan from a prompt that asks for the wrong thing.
async function attempt(task, screen, { ask, modelCalls = 0 } = {}) {
  if (typeof ask !== "function") return { planned: null, why: "no-model" };
  const answer = await ask(prompt(task, screen));
  if (!answer) return { planned: null, why: "no-answer" };
  const raw = String(answer).slice(0, 4000);
  try {
    return { planned: { ...parse(answer), modelCalls: modelCalls + 1 }, raw };
  } catch (error) {
    return { planned: null, raw, why: String(error?.message || error) };
  }
}

module.exports = { attempt, instructions, plan, prompt };
