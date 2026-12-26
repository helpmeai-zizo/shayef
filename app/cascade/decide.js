// The cascade, in the order skyfall uses: rules answer what they can with no
// model call, then the request is classified, then one control is chosen from
// the element tree, and only a request the tree cannot settle is looked at as
// a picture. What comes back is either steps to run or the reason the caller
// should ask the model exactly as it does today.
const { pick, rolesFor } = require("./ground");
const { plan, stepFor } = require("./rules");
const { route } = require("./routes");
const { plain, stripFiller } = require("./text");

// The elements a model is asked about: an id, a role, a name and a place.
// Never an image, and never what is typed inside a field.
function elements(items, routeName, { limit = 40 } = {}) {
  const role = rolesFor(routeName);
  const rows = [];
  const byRef = new Map();
  for (const item of items || []) {
    if (!item?.name || !item?.role || !role.has(item.role)) continue;
    const ref = "r" + (rows.length + 1);
    byRef.set(ref, item);
    rows.push([ref, item.role, item.name, item.x, item.y]);
    if (rows.length >= limit) break;
  }
  return { rows, byRef };
}

// A menu item closes its menu when it is pressed. That is the one effect the
// app can check by itself, with no model and no second picture.
function expectationFor(item) {
  if (item?.role !== "menuitem") return undefined;
  return { control: item.name, appears: false };
}

function withExpectations(steps, item) {
  const expect = expectationFor(item);
  return expect ? steps.map((step) => ({ ...step, expect })) : steps;
}

async function decide(task, screen, options = {}) {
  const started = performance.now();
  const items = screen?.items || [];
  const done = (result) => ({ ...result, ms: performance.now() - started });
  const ruled = plan(task, items, options);
  if (ruled)
    return done({
      ...ruled,
      steps: withExpectations(ruled.steps, ruled.item),
      source: ruled.item ? "screen" : "rule",
      roundTrips: 0,
    });

  const wanted = route(stripFiller(task));
  if (!wanted)
    return done({ handoff: "model", reason: "no-route", roundTrips: 0 });
  // A question is not a step. The model answers it, with the screen it has.
  if (wanted.route === "answer")
    return done({ handoff: "answer", roundTrips: 0 });
  if (!["click", "switch", "type"].includes(wanted.route))
    return done({ handoff: "model", reason: "not-a-step", roundTrips: 0 });

  // One call about the element to press. The list is words, so the request
  // carries no picture and no screen text beyond control labels.
  if (typeof options.ask === "function") {
    const { rows, byRef } = elements(items, wanted.route);
    if (rows.length) {
      let answer = null;
      try {
        answer = await options.ask({
          app: screen?.app || "",
          route: wanted.route,
          target: wanted.target,
          controls: rows,
        });
      } catch {
        answer = null;
      }
      const item = answer?.ref ? byRef.get(answer.ref) : null;
      if (item)
        return done({
          steps: withExpectations([stepFor(item)], item),
          route: wanted.route,
          item,
          source: "model-pick",
          roundTrips: 1,
        });
    }
  }

  // Nothing in the tree fits. The caller looks at a picture, as it does now.
  return done({ handoff: "look", reason: "no-element", roundTrips: 0 });
}

// What the person would be told a rule answered on its own, for the log.
function describe(result) {
  if (!result || result.handoff) return result?.handoff || "none";
  const steps = (result.steps || []).map((step) => step.action).join("+");
  return `${result.source}:${result.route}:${steps || "none"}`;
}

module.exports = { decide, describe, elements, expectationFor, plain, pick };
