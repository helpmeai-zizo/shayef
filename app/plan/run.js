// Running a plan: every step re-grounds its own target against the screen as it
// is now, acts through the control's own pattern, and checks what it expected.
// The model is only asked again when a step contradicts the plan.
const { pick } = require("../cascade/ground");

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
    if (step.target && ["click", "type"].includes(step.action)) {
      const items = await map();
      const found = ground(step, items);
      item = found?.item || null;
      if (!item) {
        // The screen does not have what the plan named. Ask once, with what is
        // done and what is there now, and carry on with the answer.
        if (replans >= allowed || typeof replan !== "function")
          return {
            done,
            replans,
            modelCalls,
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
    // what it expects to leave behind.
    const before = step.expect ? await observe() : null;
    await act(Array.isArray(steps2) ? steps2 : [steps2]);
    if (step.expect && !kept(step, before, await observe()))
      return { done, replans, modelCalls, stopped: "not-done:" + step.action };
    done.push(step);
  }
  return { done, replans, modelCalls, stopped: "" };
}

module.exports = { kept, run, stepFor };
