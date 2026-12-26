// The brain, in the order it was asked for: rules answer first (the cascade,
// before this is reached), then one model call makes the whole plan, then the
// app runs that plan and checks each step itself. A request the planner cannot
// make falls through to the old path with the picture, so nothing that worked
// before stops working. When that happens the person is told in one line, and
// the planner's own answer is kept, so a wrong plan can be told from a prompt
// that asked for the wrong thing.
const { attempt } = require("./plan");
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
    fallback = () => {},
    finish,
    map,
    note = () => {},
    // What he told us about his work: his folders and programs, in his words.
    profile = { folders: [], programs: [] },
    review = false,
    show = () => {},
    store = cache.create(),
    token = epoch(),
    tr = (text) => text,
    // The sentences the person reads. The app passes them already translated,
    // because that is where every other word it says lives.
    words = {},
  } = options;
  const sentences = {
    noPlan: "Couldn’t plan that; doing it the old way.",
    noStep: "Couldn’t carry that out; doing it the old way.",
    stopped: (done, why) => `Did ${done} steps, then stopped: ${why}`,
    missing: (target) => `“${target}” is not on the screen.`,
    changed: "that step changed nothing.",
    unsupported: "this build cannot do that step.",
    stoppedShort: "the plan stopped.",
    // What it tried, in the words the person reads, when a control could not
    // be found by any route.
    tried: (target, routes) =>
      `“${target}” is not on the screen, even after ${routes}.`,
    route: (name) =>
      ({
        again: "reading it again",
        nearer: "a nearer name",
        keys: "the keyboard",
        menu: "the menu",
      })[name] || name,
    ...words,
  };
  if (review) return false;
  if (typeof complete !== "function" || typeof map !== "function") return false;
  const started = performance.now();
  const where = { app, title: "" };

  const read = async () =>
    (await Promise.resolve(map({ named: true })).catch(() => null)) || [];

  const items = await read();
  if (token !== epoch()) return true;
  if (!items.length) return false;

  // Why a plan stopped, in the words the person reads.
  const because = (stopped, routes = []) => {
    const at = String(stopped).indexOf(":");
    const kind = at < 0 ? stopped : stopped.slice(0, at);
    const rest = at < 0 ? "" : stopped.slice(at + 1);
    if (kind === "missing") {
      // A missing control that was tried by other routes says which ones.
      const tried = String(routes[routes.length - 1] || "")
        .split("+")
        .filter(Boolean)
        .map((name) => sentences.route(name));
      if (!tried.length) return sentences.missing(rest);
      const last = tried.pop();
      const said = tried.length ? tried.join(", ") + " and " + last : last;
      return sentences.tried(rest, said);
    }
    if (kind === "not-done") return sentences.changed;
    if (kind === "unsupported") return sentences.unsupported;
    return sentences.stoppedShort;
  };

  // The same request in the same window, the second time, costs nothing.
  let planned = store.get(input, where);
  let calls = 0;
  if (!planned) {
    const made = await attempt(
      input,
      { app, controls: items, profile },
      {
        ask: complete,
      },
    );
    if (token !== epoch()) return true;
    planned = made.planned;
    calls = planned ? 1 : 0;
    note({
      stage: "plan",
      source: planned ? "plan" : "plan-none",
      roundTrips: calls,
      steps: planned?.steps.length || 0,
      ms: performance.now() - started,
      request: String(input).slice(0, 200),
      raw: made.raw || "",
      why: made.why || "",
      ok: !!planned,
    });
    if (!planned) {
      // Never quietly slower: one plain line, then the old way.
      fallback(sentences.noPlan);
      return false;
    }
  }

  // The one allowed correction: the screen does not have what the plan named,
  // so the model is shown what is there now and what is left to do.
  const replan = async (steps, now) => {
    const asked = [
      input,
      "The plan could not find: " + (steps[0]?.target || ""),
      "Steps still to do: " + steps.map(say).join("; "),
      "The screen now shows: " + named(now),
    ].join("\n");
    const again = await attempt(
      asked,
      { app, controls: now, profile },
      { ask: complete },
    );
    return again.planned;
  };

  // What the bar draws while the plan runs: the steps it made, in its own
  // words, and which one is happening now.
  const labels = planned.steps.map(say);
  let at = 0;
  const publish = (done) => {
    try {
      show({ steps: labels, done });
    } catch {}
  };
  publish(0);

  let said = "";
  const result = await run(planned, {
    map: read,
    act: async (steps) => {
      said = await act(steps, false);
      publish(++at);
    },
    observe: async () => ({ items: await read() }),
    replan,
  });
  if (token !== epoch()) return true;
  try {
    show(null);
  } catch {}

  note({
    stage: "plan",
    source: planned.steps.length > 1 ? "plan-once" : "plan-one-step",
    roundTrips: calls + result.replans,
    steps: result.done.length,
    // The steps themselves, for the report he reads if he was away.
    list: result.done.map((step) =>
      [step.action, step.target || step.text || ""].filter(Boolean).join(" "),
    ),
    ms: performance.now() - started,
    request: String(input).slice(0, 200),
    why: result.stopped || "",
    tried: (result.routes || []).join("; "),
    ok: !result.stopped,
  });

  // Nothing ran, so the old path can still answer it, and the person is told
  // which path they are getting.
  if (result.stopped && !result.done.length) {
    store.drop(input, where);
    fallback(sentences.noStep);
    return false;
  }
  // Part of it ran and then stopped. Say how far it got and why, and do not
  // replay the rest through another path as if nothing had happened.
  if (result.stopped) {
    store.drop(input, where);
    finish(
      sentences.stopped(
        result.done.length,
        because(result.stopped, result.routes),
      ),
    );
    return true;
  }
  store.set(input, where, planned);
  finish(said || tr("Done"));
  return true;
}

module.exports = { request };
