const { browserURL } = require("./browser");
const { withoutCommandPrefix } = require("./commands");
const { cost } = require("./controls/cost");
const { cleanName } = require("./controls/map");

// Reserve even incomplete commands locally. Neither a typo nor a missing
// window should send a page address or the contents of a field to a model.
function browserCommand(input) {
  const raw = withoutCommandPrefix(input.trimStart());
  const value = raw.trimEnd();
  if (/^open\s+browser(?:\s+app)?(?:,?\s+please)?[.!?]*$/i.test(value)) return;
  if (!/^(?:(?:open|close)\s+)?browser\b/i.test(value)) return;
  const invalid = { action: "invalid" };
  if (/^close\s+browser$/i.test(value)) return { action: "close" };
  const open = /^open\s+browser\s+(.+)$/iu.exec(value);
  if (open) {
    const url = browserURL(open[1]);
    return url ? { action: "open", url } : invalid;
  }
  // Only an explicit prefix scopes the search. Names such as “Sign in”
  // and replacement text containing “>” keep their literal meaning.
  const scoped = /^browser\s+in\s+([^>]+)>\s*(.+)$/isu.exec(raw);
  const context = scoped ? { scope: cleanName(scoped[1]) } : {};
  if (scoped && !context.scope) return invalid;
  const command = scoped ? scoped[2] : raw.replace(/^browser\s+/i, "");
  if (/^back$/iu.test(command.trim())) return { action: "back" };
  if (/^(?:refresh|reload)$/iu.test(command.trim()))
    return { action: "refresh" };
  const press = /^press\s+(.+)$/iu.exec(command.trim());
  if (press) {
    const key = cleanName(press[1]).toLowerCase();
    return key ? { action: "press", text: key } : invalid;
  }
  const scroll = /^scroll(?:\s+(up|down))?$/iu.exec(command.trim());
  if (scroll)
    return { action: "scroll", text: (scroll[1] || "down").toLowerCase() };
  const click = /^click\s+(.+)$/iu.exec(command.trimEnd());
  if (click) {
    const name = cleanName(click[1]);
    return name ? { action: "click", name, ...context } : invalid;
  }
  const field = /^(type|select)\s+([^=]+)=(?: )?([\s\S]+)$/iu.exec(command);
  if (field) {
    const name = cleanName(field[2]);
    const action = field[1].toLowerCase();
    const text = action === "select" ? cleanName(field[3]) : field[3];
    if (name && text.trim() && text.length <= 5000 && !/[\0\r]/.test(text))
      return { action, name, text, ...context };
  }
  return invalid;
}

function browserProposal({
  action,
  name,
  scope,
  role,
  origin,
  signal,
  frame,
  x,
  y,
  w,
  h,
  text,
}) {
  const item = { name, role, w, h, scope };
  const step = action === "click" ? { action, x, y } : { action, text };
  return {
    step,
    item,
    app: { name: origin },
    kind: cost(step, { item }),
    hand: true,
    browser: true,
    signal,
    frame,
  };
}

const errors = {
  missing:
    "Open a site first. Type “open browser” followed by its https:// address.",
  ambiguous: "Keep one matching control in view and check its name.",
  several: "More than one control answers to “{name}”. Say which one.",
  notfound: "“{name}” is not on this page.",
  offscreen: "“{name}” is on the page but could not be brought into view.",
  offsite: "“{name}” leads to another site, so Shayef won’t press it.",
  blocked: "“{name}” is on the page but it is switched off.",
  private: "Shayef won’t type into “{name}”.",
  covered: "“{name}” is on the page but something is covering it.",
  noback: "There is no page before this one to go back to.",
  keyname: "Shayef doesn’t know the key “{name}”. Try Enter, Tab or Escape.",
  frame:
    "This page keeps part of itself inside a frame from another site, and Shayef won’t reach into it.",
  backaway: "Going back would leave this site, so Shayef won’t follow it.",
  changed: "The page changed. Check the control and try again.",
  unconfirmed:
    "Shayef couldn’t confirm the change. Check the page before continuing.",
  refused: "Check the browser command. Use one site and one visible control.",
  closing: "The browser is still closing. Try again in a moment.",
  load: "Couldn’t open this page. Check the site’s final https:// address.",
  cancelled: "Cancelled",
};
function browserMessage(code) {
  return Object.hasOwn(errors, code) ? errors[code] : errors.refused;
}

module.exports = { browserCommand, browserProposal, browserMessage };
