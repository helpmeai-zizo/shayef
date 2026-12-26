// Which control does the request mean? UI Automation already listed every
// control in the window with a name, a role and a place, so the answer is a
// comparison of words, not a picture. A picture is only needed when the tree
// has nothing that fits.
const { overlap, plain, shared, tokens, withoutRoleWords } = require("./text");

const clickRoles = new Set([
  "button",
  "link",
  "tab",
  "menuitem",
  "listitem",
  "treeitem",
  "checkbox",
  "radio",
  "switch",
  "splitbutton",
  "slider",
]);
const typeRoles = new Set(["edit", "combobox"]);
const switchRoles = new Set(["switch", "checkbox", "radio", "menuitem"]);

// A confident answer is one clear winner. Two controls that fit equally well
// mean the request did not say which, and a person is asked instead of a coin
// being flipped.
const floor = 0.8;
const margin = 0.12;

function rolesFor(route) {
  if (route === "type") return typeRoles;
  if (route === "switch") return switchRoles;
  return clickRoles;
}

function score(item, target, route) {
  const name = plain(item.name);
  const want = plain(target);
  if (!name || !want) return 0;
  const bareName = withoutRoleWords(item.name);
  const bareWant = withoutRoleWords(target);
  const role = rolesFor(route);
  let value = 0;
  if (name === want || (bareName && bareName === bareWant)) value = 1;
  else if (name.startsWith(want + " ") || name === want) value = 0.92;
  else if (new RegExp(`(?:^|\\s)${escape(want)}(?:\\s|$)`).test(name))
    value = 0.9;
  else if (want.includes(name) && tokens(name).length) value = 0.82;
  else {
    // How much of the request the label answers, and how much of the label the
    // request used. "Save" answers "حفظ" fully; "Save as" only half.
    const asked = overlap(want, item.name);
    const used = overlap(item.name, target);
    const share = asked && used ? (asked + used) / 2 : asked;
    if (share >= 0.5) value = 0.4 + 0.5 * share;
    else if (share > 0) value = 0.35 * share;
  }
  if (value && !role.has(item.role)) value -= 0.25;
  // The longer the shared word, the less likely it is a coincidence.
  value += Math.min(0.04, shared(want, item.name) / 400);
  return Math.max(0, Math.min(1, value));
}

function escape(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function rank(items, target, route = "click") {
  const scored = [];
  for (const item of items || []) {
    if (!item?.name || !item?.role) continue;
    const value = score(item, target, route);
    if (value > 0) scored.push({ item, score: value });
  }
  scored.sort((a, b) => b.score - a.score || a.item.y - b.item.y);
  return scored;
}

// The one control the request means, or nothing. Nothing is a real answer: the
// cascade then asks a model about this one element, and only if that fails
// looks at a picture.
function pick(items, target, route = "click") {
  if (!target) return null;
  const scored = rank(items, target, route);
  const [best, next] = scored;
  if (!best || best.score < floor) return null;
  if (next) {
    if (best.score === 1 && next.score < 1) return best;
    if (best.score - next.score < margin) return null;
  }
  return best;
}

// The list a model is asked about when the words did not settle it: names and
// roles only, never an image, never the text inside a field.
function summary(items, { limit = 40, route = "click" } = {}) {
  const role = rolesFor(route);
  const rows = [];
  for (const item of items || []) {
    if (!item?.name || !item?.role) continue;
    if (!role.has(item.role)) continue;
    rows.push([
      item.ref ?? "r" + (rows.length + 1),
      item.role,
      item.name,
      item.x,
      item.y,
    ]);
    if (rows.length >= limit) break;
  }
  return rows;
}

// The screen as the router sees it: which app, and the controls that can be
// acted on, capped so the request stays short.
function describe(items, { app = "", limit = 64 } = {}) {
  const rows = [];
  for (const item of items || []) {
    if (!item?.name || !item?.role) continue;
    rows.push([item.ref ?? "r" + (rows.length + 1), item.role, item.name]);
    if (rows.length >= limit) break;
  }
  return { app, controls: rows };
}

module.exports = {
  clickRoles,
  describe,
  floor,
  margin,
  pick,
  rank,
  rolesFor,
  score,
  summary,
  switchRoles,
  typeRoles,
};
