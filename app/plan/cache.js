// The same request, the second and hundredth time, should not cost a model call.
// What worked is kept per app and window title, keyed by the words of the
// request, and dropped the moment a step fails so a stale plan is never replayed.
const limits = { kept: 200 };

function key(task, { app = "", title = "" } = {}) {
  return [
    app,
    title,
    String(task || "")
      .trim()
      .toLowerCase(),
  ]
    .join("\u0000")
    .slice(0, 400);
}

function create({ kept = limits.kept } = {}) {
  const plans = new Map();
  return {
    get(task, screen) {
      const found = plans.get(key(task, screen));
      if (!found) return null;
      // A replay is only worth it if it still has steps to run.
      return found.steps?.length ? found : null;
    },
    set(task, screen, plan) {
      if (!plan?.steps?.length) return;
      plans.delete(key(task, screen));
      plans.set(key(task, screen), {
        steps: plan.steps,
        note: plan.note || "",
      });
      while (plans.size > kept) plans.delete(plans.keys().next().value);
    },
    drop(task, screen) {
      plans.delete(key(task, screen));
    },
    size: () => plans.size,
  };
}

module.exports = { create, key, limits };
