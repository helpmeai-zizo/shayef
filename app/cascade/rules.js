// The instant layer. A request that names something on screen, a key, an app
// or a scroll is answered here, with no model call and no picture. This is the
// tier that turns the common case into a step in a few milliseconds.
//
// Order matters. The instant layer answers keys, apps and scrolling
// before it looks at the tree, and so does this one, except for typing: "type
// hello in the search box" must not become "type hello in the search box".
const { local } = require("../commands");
const { shortcut } = require("../shortcuts");
const { pick } = require("./ground");
const { route } = require("./routes");
const { plain, quoted, split, stripFiller } = require("./text");
const { resolve } = require("../profile");

// Opening his own work by the words he uses for it: the folder or program he
// saved on the first run, at its exact path, with no model call and nothing
// guessed from the screen. Only an opening request counts; anything else he
// says about that folder is a new request once it is open.
// Word by word: a word boundary does not work on Arabic letters in JavaScript,
// and "افتح" inside another word is not the same request.
const opening = new Set([
  "open",
  "show",
  "افتح",
  "افتحلي",
  "روح",
  "هات",
  "وريني",
  "اظهر",
  "open,",
]);
function hisWork(task, profile) {
  if (!profile) return null;
  // A request with a second part is answered part by part below, so the folder
  // is opened there and the rest is decided once the screen has changed.
  if (split(task)) return null;
  const words = plain(task)
    .split(" ")
    .map((one) => one.replace(/[,،.]/g, ""));
  if (!words.some((one) => opening.has(one))) return null;
  const [found] = resolve(profile, task);
  if (!found?.path) return null;
  return {
    steps: [{ action: "open", text: found.path }],
    route: "profile",
    item: { name: found.name, path: found.path },
  };
}

const stepFor = (item, action = "click") => ({
  action,
  text: item.name,
  x: item.x,
  y: item.y,
});

// The box a request names after "in", "into", "في" and so on. Only the words
// that follow the last of them count.
function fieldName(text) {
  // Only the words outside the quotes count: "flights to cairo" contains a
  // "to" that names nothing.
  const around = quoted(text)?.around ?? text;
  const pattern =
    /(?:\s+(?:in|into|inside|to)\s+(?:the\s+)?|\s+(?:في|فى|جوه|داخل|على)\s*(?:ال)?)(\S.{0,119})$/giu;
  let last = "";
  for (const match of around.matchAll(pattern)) last = match[1].trim();
  return last;
}

// Typing is the one route that has to be read before the key table, because
// the key table would type the whole sentence into whatever has the caret.
function typeRequest(task, items) {
  const spoken = quoted(task);
  const typeVerb =
    /^(?:type|write|enter|fill(?:\s+in)?|اكتب|ادخل|املأ)\b/iu.test(
      stripFiller(task),
    );
  if (!spoken && !typeVerb) return null;
  const words = spoken ? spoken.around : stripFiller(task);
  const wanted = route(words);
  if (wanted?.route !== "type" && !(spoken && typeVerb)) return null;
  const value = spoken?.text ?? wanted?.text ?? "";
  if (!value) return null;
  const field = fieldName(words) || (spoken ? "" : wanted?.target || "");
  // Unquoted words with no box named are not certainly text to type: "write a
  // poem about the sea" asks for one, it does not paste a sentence. Those go
  // to the model. A quoted string is the person saying exactly what goes in,
  // and a named box says where.
  if (!field && !spoken) return null;
  if (!field)
    return { steps: [{ action: "type", text: value }], route: "type" };
  const box = pick(items, field, "type");
  if (!box) return null;
  return {
    steps: [stepFor(box.item), { action: "type", text: value }],
    route: "type",
    item: box.item,
    score: box.score,
  };
}

// A named control to press, or a switch whose state is read first. A switch
// that is already the way the person wants it is left alone, which is a step
// that cannot go wrong.
function pressRequest(task, items) {
  const wanted = route(stripFiller(task));
  if (!wanted) return null;
  if (wanted.route === "switch") {
    const found = pick(items, wanted.target, "switch");
    if (!found) return null;
    const state = found.item.target?.control?.state;
    if (typeof state === "boolean" && typeof wanted.want === "boolean")
      return {
        steps: state === wanted.want ? [] : [stepFor(found.item)],
        route: "switch",
        item: found.item,
        score: found.score,
        already: state === wanted.want,
      };
    return {
      steps: [stepFor(found.item)],
      route: "switch",
      item: found.item,
      score: found.score,
    };
  }
  if (wanted.route !== "click" || !wanted.target) return null;
  const found = pick(items, wanted.target, "click");
  if (!found) return null;
  return {
    steps: [stepFor(found.item)],
    route: "click",
    item: found.item,
    score: found.score,
    confirm: wanted.confirm,
  };
}

// Keys, apps and scrolling, answered by the app's own tables. These never look
// at the screen.
function offScreen(
  task,
  { language = "auto", platform = process.platform } = {},
) {
  const text = plain(task);
  if (!text) return null;
  const step = shortcut(text, platform) || local(task, language, platform);
  if (!step || typeof step !== "object" || !step.action) return null;
  // The two that do look at the screen are left to pressRequest().
  if (step.action === "label" || step.action === "click") return null;
  // Typing that names a box, or quotes the words, belongs to typeRequest():
  // here the key table would type the whole sentence, quotes and all, into
  // whatever happens to have the caret.
  if (step.action === "type" && (fieldName(task) || quoted(task))) return null;
  return { steps: [step], route: step.action };
}

function plan(task, items, options = {}) {
  const whole =
    hisWork(task, options.profile) ||
    typeRequest(task, items) ||
    offScreen(task, options) ||
    pressRequest(task, items);
  if (whole) return whole;
  // "Open Settings then turn on Bluetooth": the first part is answered here,
  // and the rest is a new request once the screen has changed. Nothing after
  // the first part is guessed at from a screen that has not changed yet.
  const parts = split(task);
  if (!parts) return null;
  const first =
    typeRequest(parts[0], items) ||
    offScreen(parts[0], options) ||
    pressRequest(parts[0], items);
  return first ? { ...first, rest: parts[1] } : null;
}

module.exports = {
  fieldName,
  hisWork,
  plan,
  offScreen,
  plan,
  pressRequest,
  stepFor,
  typeRequest,
};
