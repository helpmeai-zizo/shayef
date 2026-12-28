// What happened while he was not looking. A task that runs on its own leaves a
// short report he can read afterwards, and the newest few are kept.
const limits = 20;

// Without a translator, the sentence is English with its values filled in.
function plain(text, values = {}) {
  return String(text).replace(/\{(\w+)\}/g, (all, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : all,
  );
}

function line(value, limit = 200) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

// The report as a person reads it: what he asked, what ran, what it left, and
// where it stopped, in his own language. `say` is the app's translator, so the
// labels are the same words every other sentence uses, and the values are
// filled the same way; the stop itself arrives already worded, because the
// sentence that explains it is the one the app shows on screen.
function report({ request, done = [], stopped = "", at } = {}, say = plain) {
  const rows = [
    say("Request: {request}", { request: line(request) }),
    say("When: {when}", { when: line(at || new Date().toISOString(), 40) }),
    say("Steps done: {n}", { n: done.length }),
  ];
  for (const step of done.slice(0, 12))
    rows.push(
      "  - " +
        (typeof step === "string"
          ? line(step, 120)
          : line(
              [step.action, step.target || step.text || ""]
                .filter(Boolean)
                .join(" "),
              120,
            )),
    );
  rows.push(
    stopped
      ? say("Stopped: {why}", { why: line(stopped, 240) })
      : say("Stopped: no, it finished"),
  );
  return rows.join("\n");
}

// A name for the file: sortable, and the same shape every time.
function name(at = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return [
    at.getFullYear(),
    pad(at.getMonth() + 1),
    pad(at.getDate()),
    "-",
    pad(at.getHours()),
    pad(at.getMinutes()),
    pad(at.getSeconds()),
    ".txt",
  ].join("");
}

// Keep the newest, drop the rest. `list` is what the folder holds now.
function keep(list, at = limits) {
  return [...list].sort().slice(-at);
}

module.exports = { keep, limits, name, report };
