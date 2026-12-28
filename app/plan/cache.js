// The same request, the second and hundredth time, should not cost a model call.
// What worked is kept per app and window title, keyed by the words of the
// request, and dropped the moment a step fails so a stale plan is never replayed.
const limits = { kept: 200 };

// His words, as the same words. Arabic spelling varies (hamza, ة or ه, ى or ي,
// diacritics) and people add «من فضلك» or «please» when they repeat themselves.
// None of that changes what he is asking for, so none of it changes the key.
// Nothing else is touched: the same words in another order, or one word
// swapped, is a different request and must not replay a plan.
const filler = /(?:^|\s)(?:من فضلك|لو سمحت|please|pls)(?=\s|$)/g;
function words(task) {
  return String(task || "")
    .normalize("NFC")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(filler, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function key(task, { app = "", title = "" } = {}) {
  return [app, title, words(task)].join("\u0000").slice(0, 400);
}

// How an older build stored the same thing: his words exactly as typed. Plans
// he has already taught it are looked up there too, so an update never throws
// away what it learned before.
function legacy(task, { app = "", title = "" } = {}) {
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
  // The file is read on first use, not at creation: the app knows where its
  // own files live a moment after this is made.
  let loaded = false;
  const ready = () => {
    if (loaded) return;
    loaded = true;
    if (typeof load !== "function") return;
    try {
      for (const [one, plan] of load() || [])
        if (typeof one === "string" && plan?.steps?.length)
          plans.set(one, plan);
    } catch {}
  };
  return {
    get(task, screen) {
      ready();
      const found =
        plans.get(key(task, screen)) || plans.get(legacy(task, screen));
      if (!found) return null;
      // A replay is only worth it if it still has steps to run.
      return found.steps?.length ? found : null;
    },
    set(task, screen, plan) {
      ready();
      if (!plan?.steps?.length) return;
      plans.delete(key(task, screen));
      plans.delete(legacy(task, screen));
      plans.set(key(task, screen), {
        steps: plan.steps,
        note: plan.note || "",
        // The words he actually used, for the list he reads: the key is
        // normalized, and a list of his own sentences should not be.
        request: String(task || "")
          .trim()
          .slice(0, 200),
      });
      while (plans.size > kept) plans.delete(plans.keys().next().value);
      keep();
    },
    drop(task, screen) {
      ready();
      plans.delete(key(task, screen));
      plans.delete(legacy(task, screen));
      keep();
    },
    // Forgetting by the key itself, which is what the list he reads holds.
    forgetKey(one) {
      ready();
      if (plans.delete(one)) keep();
    },
    entries: () => {
      ready();
      return [...plans];
    },
    size: () => {
      ready();
      return plans.size;
    },
  };
}

// A key back into the three things it was made of, for the list he reads.
function split(one) {
  const [app = "", title = "", task = ""] = String(one || "").split("\u0000");
  return [app, title, task];
}

module.exports = { create, key, legacy, limits, split, words };
