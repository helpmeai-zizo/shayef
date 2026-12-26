// What kind of step is this? Skyfall asks a model. Here the answer costs
// nothing: the words in the request already say whether a thing is pressed,
// typed into, switched, opened or asked about. Only a request that says none
// of those goes to the model, and it goes with the screen as it is.
const { plain, quoted, stripFiller, withoutRoleWords } = require("./text");

const keyWords =
  /^(?:enter|return|escape|esc|tab|space|backspace|delete|home|end|page ?up|page ?down|up|down|left|right|f1[0-2]?|ctrl|alt|shift|win|windows)(?:\s*\+\s*\w+)?$/i;

// Anything that cannot be undone asks first, whatever the confidence. The list
// follows skyfall's, plus the words people use in Arabic for the same things.
// Arabic has no word boundary in a JavaScript regular expression, so the two
// scripts are matched separately rather than with one \b.
const latinIrreversible = new RegExp(
  "\\b(?:" +
    [
      "delete",
      "remove",
      "erase",
      "format",
      "uninstall",
      "empty",
      "trash",
      "discard",
      "overwrite",
      "reset",
      "shut down",
      "restart",
      "sign out",
      "log out",
      "pay",
      "buy",
      "send",
      "submit",
      "confirm",
      "allow",
    ].join("|") +
    ")\\b",
  "iu",
);
const arabicIrreversible =
  /(?:^|[\s،])(?:حذف|امسح|مسح|فرمت|شيل|اطفي|ريستارت|دفع|اشتري|ابعت|ارسال|وافق|اسمح)(?=$|[\s،])/u;

function danger(target) {
  const text = plain(target);
  return latinIrreversible.test(text) || arabicIrreversible.test(text);
}

const patterns = [
  // A switch is its own route: the state is read first, and a control that is
  // already the way the person wants it is not pressed at all.
  {
    route: "switch",
    match: /^(?:turn|switch|put)\s+(on|off)\s+(?:the\s+)?(.{1,120})$/iu,
    target: (m) => m[2],
    want: (m) => m[1].toLowerCase() === "on",
  },
  {
    route: "switch",
    match: /^(?:enable|check|activate|select)\s+(?:the\s+)?(.{1,120})$/iu,
    target: (m) => m[1],
    want: () => true,
  },
  {
    route: "switch",
    match: /^(?:disable|uncheck|deactivate)\s+(?:the\s+)?(.{1,120})$/iu,
    target: (m) => m[1],
    want: () => false,
  },
  {
    route: "switch",
    match: /^(شغل|فعل|اقفل|عطل|اوقف)\s+(?:ال)?(.{1,120})$/u,
    target: (m) => m[2],
    want: (m) => /^(?:شغل|فعل)$/u.test(m[1]),
  },
  // Typing names the words and, when it can, the box they go in.
  {
    route: "type",
    match:
      /^(?:type|write|enter|fill(?:\s+in)?)\s+(.{1,400}?)(?:\s+(?:in|into|inside|to)\s+(?:the\s+)?(.{1,120}))?$/iu,
    target: (m) => m[2] || "",
    text: (m) => m[1],
  },
  {
    route: "type",
    match:
      /^(?:اكتب|ادخل|املأ|املا)\s+(.{1,400}?)(?:\s+(?:في|فى|جوه|داخل|على)\s+(?:ال)?(.{1,120}))?$/u,
    target: (m) => m[2] || "",
    text: (m) => m[1],
  },
  // Pressing a named thing. A key name is not a thing on screen, so it is left
  // to the local key table, which runs before this.
  {
    route: "click",
    match:
      /^(?:click|tap|press|hit|choose|pick|select)\s+(?:on\s+|the\s+|على\s+|علي\s+)?(.{1,160})$/iu,
    target: (m) => m[1],
  },
  {
    route: "click",
    match: /^(?:اضغط|دوس|اختار|اختر|علم)\s+(?:على\s+|علي\s+|ال)?(.{1,160})$/u,
    target: (m) => m[1],
  },
  { route: "scroll", match: /^(?:scroll|page\s+(?:up|down))/iu },
  { route: "open", match: /^(?:open|launch|start|run|افتح|شغل)\s+/iu },
  {
    route: "answer",
    match:
      /^(?:what|where|which|who|how|why|is|are|was|were|does|did|can|could|ايه|إيه|فين|مين|ليه|ازاي|هل|كام)\b/iu,
  },
];

// The words a request uses to name the thing it wants pressed, with the words
// that only say what kind of thing it is taken out.
function named(target) {
  return withoutRoleWords(target || "");
}

function route(value) {
  const text = stripFiller(value || "");
  if (!text) return null;
  const found = quoted(text);
  const spoken = found ? found.around.trim() : text;
  if (keyWords.test(spoken)) return { route: "press", target: spoken };
  if (/\?$|؟$/.test(spoken)) return { route: "answer", target: spoken };
  for (const entry of patterns) {
    const match = entry.match.exec(spoken);
    if (!match) continue;
    const target = entry.target ? named(entry.target(match)) : "";
    const step = { route: entry.route, target, text: text };
    if (entry.text) step.text = entry.text(match).trim();
    if (entry.want) step.want = entry.want(match);
    if (entry.route === "click" || entry.route === "switch")
      step.confirm = danger(target);
    return step;
  }
  // A bare name is a request to press it: "Save", "حفظ", "Bluetooth".
  const bare = named(spoken);
  if (!bare || bare.split(/\s+/).length > 6) return null;
  return {
    route: "click",
    target: bare,
    text,
    bare: true,
    confirm: danger(bare),
  };
}

module.exports = { danger, keyWords, named, route };
