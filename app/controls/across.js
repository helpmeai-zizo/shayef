// A request in one script naming a control whose own name is in another cannot
// be compared letter by letter: «علامة اليوتيوب» and "YouTube" share nothing a
// machine can match. Rather than press unchecked, ask one short question over
// the numbered control list the app already read, and press only the control
// that answer names. When there is no answer, nothing is pressed.
const { hit, center } = require("./map");
const { elements } = require("../cascade/decide");

const latin = /[a-z]/i;
const other = /[\u0600-\u06ff\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/;
function differentScripts(one, two) {
  const a = String(one || ""),
    b = String(two || "");
  if (!a || !b) return false;
  return (latin.test(a) && other.test(b)) || (other.test(a) && latin.test(b));
}

// Returns the step to run: the same one when the names can be compared, or one
// pointing at the control the question chose. Throws when the answer names
// nothing, because pressing the model's point would be a guess.
async function resolveAcross({
  step,
  items,
  asker,
  app = "",
  route = "click",
}) {
  if (!step || !step.action?.includes("click") || !step.text) return step;
  const item = hit(items || [], step.x, step.y);
  if (!item?.name || !differentScripts(step.text, item.name)) return step;
  if (typeof asker !== "function") return step;
  const { rows, byRef } = elements(items, route);
  if (!rows.length) return step;
  let answer = null;
  try {
    answer = await asker({ app, route, target: step.text, controls: rows });
  } catch {
    answer = null;
  }
  const chosen = answer?.ref ? byRef.get(answer.ref) : null;
  if (!chosen) throw Error("Paused · That is not the control you named.");
  return { ...step, ...center(chosen), text: chosen.name, across: true };
}

module.exports = { differentScripts, resolveAcross };
