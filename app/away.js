// What happened while he was not looking. A task that runs on its own leaves a
// short report he can read afterwards, and the newest few are kept.
const limits = 20;

function line(value, limit = 200) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

// The report as a person reads it: what he asked, what ran, what it left, and
// where it stopped, including what it tried before stopping.
function report({ request, done = [], stopped = "", tried = "", at } = {}) {
  const rows = [
    "Request: " + line(request),
    "When: " + line(at || new Date().toISOString(), 40),
    "Steps done: " + done.length,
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
      ? "Stopped: " +
          line(stopped, 200) +
          (tried ? " (tried: " + line(tried, 200) + ")" : "")
      : "Stopped: no, it finished",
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
