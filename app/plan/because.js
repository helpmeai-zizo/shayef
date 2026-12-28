// Why a plan stopped, in the words the person reads. The message on screen and
// the report he reads when he comes back to the machine say it the same way, so
// the same sentence is built here for both.
const defaults = {
  missing: (target) => `“${target}” is not on the screen.`,
  changed: "that step changed nothing.",
  unsupported: "this build cannot do that step.",
  stoppedShort: "the plan stopped.",
  // What it tried, in the words the person reads, when a control could not be
  // found by any route.
  tried: (target, routes) =>
    `“${target}” is not on the screen, even after ${routes}.`,
  route: (name) =>
    ({
      again: "reading it again",
      nearer: "a nearer name",
      keys: "the keyboard",
      menu: "the menu",
    })[name] || name,
};

function because(stopped, routes = [], sentences = defaults) {
  const text = String(stopped ?? "");
  if (!text) return "";
  const at = text.indexOf(":");
  const kind = at < 0 ? text : text.slice(0, at);
  const rest = at < 0 ? "" : text.slice(at + 1);
  if (kind === "missing") {
    // A missing control that was tried by other routes says which ones.
    const tried = String(routes[routes.length - 1] || "")
      .split("+")
      .filter(Boolean)
      .map((name) => sentences.route(name));
    if (!tried.length) return sentences.missing(rest);
    const last = tried.pop();
    const said = tried.length ? tried.join(", ") + " and " + last : last;
    return sentences.tried(rest, said);
  }
  if (kind === "not-done") return sentences.changed;
  if (kind === "unsupported") return sentences.unsupported;
  return sentences.stoppedShort;
}

module.exports = { because, defaults };
