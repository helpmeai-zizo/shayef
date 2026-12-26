// The brain, in the order it was asked for: rules answer first (the cascade,
// before this is reached), then one model call makes the whole plan, then the
// app runs that plan and checks each step itself. A request the planner cannot
// make falls through to the old path with the picture, so nothing that worked
// before stops working.
const { plan: makePlan } = require("./plan");
const { run } = require("./run");
const cache = require("./cache");

const named = (items) =>
  (items || [])
    .slice(0, 40)
    .map((item) => item.name)
    .filter(Boolean)
    .join(", ");

// What a step is, in words, for the one re-plan that is allowed.
const say = (step) =>
  [step.action, step.target || step.text || ""].filter(Boolean).join(" ");

async function request(input, options = {}) {
  const {
    act,
    app = "",
    complete,
    epoch = () => 0,
    finish,
    map,
    note = () => {},
    review = false,
    store = cache.create(),
    token = epoch(),
    tr = (text) => text,
  } = options;
  if (review) return false;
  if (typeof complete !== "function" || typeof map !== "function") return false;
  const started = performance.now();
  const where = { app, title: "" };

  const read = async () =>
    (await Promise.resolve(map({ named: true })).catch(() => null)) || [];

  const items = await read();
  if (token !== epoch()) return true;
  if (!items.length) return false;

  // The same request in the same window, the second time, costs nothing.
  let planned = store.get(input, where);
  let calls = 0;
  if (!planned) {
    planned = await makePlan(
      input,
      { app, controls: items },
      { ask: complete },
    );
    if (token !== epoch()) return true;
    calls = planned ? 1 : 0;
    if (!planned) {
      note({
        stage: "plan",
        source: "plan-none",
        roundTrips: 0,
        ms: performance.now() - started,
      });
      return false;
    }
  }

  // The one allowed correction: the screen does not have what the plan named,
  // so the model is shown what is there now and what is left to do.
  const replan = async (steps, now) => {
    if (typeof complete !== "function") return null;
    const asked = [
      input,
      "The plan could not find: " + (steps[0]?.target || ""),
      "Steps still to do: " + steps.map(say).join("; "),
      "The screen now shows: " + named(now),
    ].join("\n");
    return makePlan(asked, { app, controls: now }, { ask: complete });
  };

  let said = "";
  const result = await run(planned, {
    map: read,
    act: async (steps) => {
      said = await act(steps, false);
    },
    observe: async () => ({ items: await read() }),
    replan,
  });
  if (token !== epoch()) return true;

  note({
    stage: "plan",
    source: planned.steps.length > 1 ? "plan-once" : "plan-one-step",
    roundTrips: calls + result.replans,
    steps: result.done.length,
    ms: performance.now() - started,
  });

  // Nothing ran, so the old path can still answer it.
  if (result.stopped && !result.done.length) {
    store.drop(input, where);
    return false;
  }
  // Part of it ran and then stopped. Say which part, and do not replay the
  // rest through another path as if nothing had happened.
  if (result.stopped) {
    store.drop(input, where);
    finish(
      tr("Did {done} steps, then stopped at “{step}”.", {
        done: result.done.length,
        step: result.stopped.split(":").slice(1).join(":") || "?",
      }),
    );
    return true;
  }
  store.set(input, where, planned);
  finish(said || tr("Done"));
  return true;
}

module.exports = { request };
