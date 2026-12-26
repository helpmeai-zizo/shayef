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

// A plan he has run once is worth keeping across a restart: the second time he
// asks for the same thing, the answer is already here. What is kept is only
// what actually ran, and a step that no longer matches the screen still stops
// the plan, so a remembered plan is never a blind replay.
function create({ kept = limits.kept, load, save } = {}) {
  const plans = new Map();
  const keep = () => {
    if (typeof save !== "function") return;
    try {
      save([...plans]);
    } catch {}
  };
  if (typeof load === "function") {
    try {
      for (const [one, plan] of load() || [])
        if (typeof one === "string" && plan?.steps?.length)
          plans.set(one, plan);
    } catch {}
  }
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
      keep();
    },
    drop(task, screen) {
      plans.delete(key(task, screen));
      keep();
    },
    // Forgetting by the key itself, which is what the list he reads holds.
    forgetKey(one) {
      if (plans.delete(one)) keep();
    },
    entries: () => [...plans],
    size: () => plans.size,
  };
}

// A key back into the three things it was made of, for the list he reads.
function split(one) {
  const [app = "", title = "", task = ""] = String(one || "").split("\u0000");
  return [app, title, task];
}

module.exports = { create, key, limits, split };
