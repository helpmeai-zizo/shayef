// Running a plan: every step re-grounds its own target against the screen as it
// is now, acts through the control's own pattern, and checks what it expected.
// The model is only asked again when a step contradicts the plan.
const { pick, rank } = require("../cascade/ground");
const { shared, withoutRoleWords } = require("../cascade/text");

// A menu takes a moment to appear. These are the waits between looks: short
// first, because most menus are there at once, longer only if they are not.
const looks = [60, 120, 180, 240];
const settle = looks[0];

const route = (action) => (action === "type" ? "type" : "click");

// Did the step leave what it said it would? A named control appearing or going
// away, or a window title that now reads a certain way. No model is involved.
function kept(step, before, after) {
  const expect = step.expect;
  if (!expect) return true;
  const names = (items) => new Set((items || []).map((item) => item.name));
  const was = names(before.items);
  const now = names(after.items);
  if (expect.control) {
    const here = now.has(expect.control);
    if (expect.appears === true && !here) return false;
    if (expect.appears === false && here) return false;
    if (expect.appears === undefined && !here && was.has(expect.control))
      return false;
  }
  // A title this caller cannot read is unknown, not broken: the app does not
  // report a window title everywhere it runs.
  if (
    expect.title &&
    after.title !== undefined &&
    !String(after.title).includes(expect.title)
  )
    return false;
  return true;
}

// A shortcut for the thing the step names, when the app knows one. This is the
// keyboard route: the same job as the missing control, without guessing where
// that control would have been.
const shortcuts = [
  [/\b(?:save|حفظ|احفظ|احفظه)\b/i, "control+s"],
  [/\b(?:save as|حفظ باسم)\b/i, "control+shift+s"],
  [/\b(?:open|افتح)\b/i, "control+o"],
  [/\b(?:print|اطبع)\b/i, "control+p"],
  [/\b(?:find|search|ابحث|دور)\b/i, "control+f"],
  [/\b(?:new|جديد)\b/i, "control+n"],
  [/\b(?:close|اقفل|اغلق)\b/i, "control+w"],
  [/\b(?:copy|انسخ|كوبي)\b/i, "control+c"],
  [/\b(?:paste|الصق|بست)\b/i, "control+v"],
  [/\b(?:undo|تراجع|رجوع)\b/i, "control+z"],
  [/\b(?:select all|حدد الكل)\b/i, "control+a"],
  [/\b(?:settings|الاعدادات|الإعدادات)\b/i, "control+comma"],
  [/\b(?:help|مساعدة)\b/i, "f1"],
  [/\b(?:refresh|تحديث)\b/i, "f5"],
];
const shortcutFor = (target) => {
  const text = String(target || "");
  for (const [pattern, chord] of shortcuts)
    if (pattern.test(text)) return chord;
  return null;
};

// The next best control when the exact words found nothing: a control whose name
// contains what was asked («حفظ» inside «حفظ باسم»), taken only when one control
// answers and no other is close. It is still a control that is on the screen.
function nearer(items, target) {
  const scored = [
    ...rank(items, target, "click"),
    ...rank(items, target, "type"),
  ]
    .filter((one) => one.score >= 0.5)
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return null;
  // A near name still has to share a real word with what was asked. Two icons
  // side by side score alike, and pressing the wrong one looks like it worked,
  // which is worse than asking. Without a shared word this rung declines.
  const asked = withoutRoleWords(target);
  const named = withoutRoleWords(best.item.name);
  if (shared(asked, named) < 3) return null;
  const next = scored.find((one) => one.item !== best.item);
  if (next && best.score - next.score < 0.1) return null;
  return best.item;
}

// The step the app would actually run: the same shape the cascade produces, so
// review, approval, takeover and the target re-check are unchanged.
function stepFor(step, item) {
  if (step.action === "open" || step.action === "press")
    return { action: step.action, text: step.target || step.text || "" };
  if (step.action === "scroll")
    return { action: "scroll", dy: /up/i.test(step.text || "") ? -600 : 600 };
  if (step.action === "type" && !item)
    return { action: "type", text: step.text || "" };
  if (step.action === "click" || step.action === "type") {
    if (!item) return null;
    const at = { action: "click", text: item.name, x: item.x, y: item.y };
    return step.action === "click"
      ? at
      : [at, { action: "type", text: step.text || "" }];
  }
  return null;
}

async function run(plan, deps) {
  const {
    act,
    ground = (step, items) => {
      const found = pick(items, step.target, route(step.action));
      // A click on a text field is still a click: the field's role is not in
      // the click list, so look among the fields before calling it missing.
      if (!found && step.action === "click")
        return pick(items, step.target, "type");
      return found;
    },
    map,
    observe,
    replan,
    replans: allowed = 1,
    limit = 12,
  } = deps;
  const done = [];
  // Which alternate routes carried a step that the plan's own words missed.
  const routes = [];
  let steps = [...plan.steps];
  let replans = 0;
  let modelCalls = plan.modelCalls || 0;
  while (steps.length) {
    if (done.length >= limit)
      return { done, replans, modelCalls, stopped: "limit" };
    const step = steps.shift();
    let item = null;
    // Only a step that acts on a control is grounded against the screen; an
    // app name or a key is carried out as it is.
    // The read a control was grounded on. It goes with the step to whoever
    // presses it, so "was it on screen" is measured against the read the app
    // actually acted on, not against a later one.
    let grounded = null;
    if (step.target && ["click", "type"].includes(step.action)) {
      const items = await map();
      grounded = items;
      const found = ground(step, items);
      item = found?.item || null;
      if (!item) {
        // The screen does not have what the plan named. Before giving up, try
        // another route: read again, take the nearest name, use the keyboard,
        // or open the menu. Every rung reads the screen and only ever acts on a
        // control that is really there.
        const tried = [];
        const again = async () => {
          const now = await map();
          return { items: now, found: ground(step, now)?.item || null };
        };
        tried.push("again");
        let seen = await again();
        if (!seen.found) {
          tried.push("nearer");
          seen.found = nearer(seen.items, step.target);
        }
        if (seen.found) item = seen.found;
        if (!item) {
          const chord = shortcutFor(step.target);
          if (chord) {
            tried.push("keys");
            await act([{ action: "press", text: chord }]);
            // A key does the job without a control to press, so the step is
            // only done if it left what it said it would.
            if (
              !step.expect ||
              kept(step, { items: seen.items }, await observe())
            ) {
              if (tried.length) routes.push(tried.join("+"));
              done.push({ ...step, route: "keys" });
              continue;
            }
          }
          tried.push("menu");
          await act([{ action: "press", text: "alt" }]);
          // A menu takes a moment to appear. Reading it once too early finds
          // the window as it was, so it is read until the item is there, with a
          // short deadline rather than one fixed guess.
          // Look again while the screen is still changing, and stop as soon
          // as two looks agree: a screen that has stopped moving will not
          // produce the control by waiting longer, and the person is paying
          // for every one of those waits.
          const names = (reading) =>
            (reading.items || []).map((item) => item.name).join("|");
          for (const wait of looks) {
            if (seen.found) break;
            const before = names(seen);
            await new Promise((done) => setTimeout(done, wait));
            seen = await again();
            if (!seen.found && names(seen) === before) break;
          }
          if (seen.found) item = seen.found;
          // A menu left open would change the screen for every step after this
          // one, so a route that does not pay off puts the window back.
          else {
            await act([{ action: "press", text: "escape" }]);
            await new Promise((done) => setTimeout(done, settle));
          }
        }
        // A control found by another route is confirmed on a fresh read right
        // before it is pressed: if it moved away in the meantime, it is not
        // pressed and the plan carries on to the next route.
        if (item) {
          const now = await map();
          const still = ground(step, now)?.item || nearer(now, step.target);
          if (!still || still.name !== item.name) item = null;
          else {
            item = still;
            grounded = now;
          }
        }
        // Every route that was tried is recorded, whether or not one worked,
        // so a stop can say what it tried.
        if (tried.length) routes.push(tried.join("+"));
      }
      if (!item) {
        // Every route was tried. Ask once, with what is done and what is there
        // now, and carry on with the answer.
        if (replans >= allowed || typeof replan !== "function")
          return {
            done,
            replans,
            modelCalls,
            routes,
            stopped: "missing:" + step.target,
          };
        replans++;
        const again = await replan([step, ...steps], items);
        modelCalls++;
        if (!again?.steps?.length)
          return {
            done,
            replans,
            modelCalls,
            routes,
            stopped: "missing:" + step.target,
          };
        steps = [...again.steps];
        continue;
      }
    }
    const steps2 = stepFor(step, item);
    if (!steps2)
      return {
        done,
        replans,
        modelCalls,
        stopped: "unsupported:" + step.action,
      };
    // Reading the screen twice per step is only worth it when the step said
    // what it expects to leave behind. When the step acts on a control, the
    // read it was grounded on is already that baseline, and a truer one: it is
    // the screen the app acted on, not a later look at it.
    const before = !step.expect
      ? null
      : grounded
        ? { items: grounded }
        : await observe();
    await act(Array.isArray(steps2) ? steps2 : [steps2], { items: grounded });
    if (step.expect && !kept(step, before, await observe()))
      return { done, replans, modelCalls, stopped: "not-done:" + step.action };
    done.push(step);
  }
  return { done, replans, modelCalls, routes, stopped: "" };
}

module.exports = { kept, run, stepFor };
