// What the app has learned from him: the requests it has run once, kept so the
// next time costs nothing. He can read the list and forget one or all of them,
// in his own words or in English, from the bar he already types in.
const { split } = require("./plan/cache");

const review =
  /^(?:learned plans|what have you learned|الخطط|الخطط اللي اتعلمتها|خطط اتعلمتها)$/i;
const forget = /^(?:forget|انسى|امسح)\s+(.+)$/i;

function command(text) {
  const line = String(text || "").trim();
  if (!line) return null;
  if (review.test(line)) return { action: "review" };
  const match = forget.exec(line);
  if (!match) return null;
  const which = match[1].trim();
  if (/^(?:all|everything|الكل|كلهم)$/i.test(which))
    return { action: "forget", all: true };
  // Arabic-Indic digits are what an Arabic keyboard gives him.
  const digits = which.replace(/[\u0660-\u0669]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660),
  );
  if (!/^\d{1,3}$/.test(digits)) return null;
  return { action: "forget", which: Number(digits) };
}

// One row per learned plan, in the order he would read them: the app it was
// learned in, then the words he used.
function rows(entries) {
  return (entries || []).map(([one, plan]) => {
    const [app = "", , request = ""] = split(one);
    // The sentence he said, not the normalized key it is stored under.
    return {
      app,
      request: plan?.request || request,
      steps: plan?.steps?.length || 0,
    };
  });
}

function reply(entries, tr) {
  const list = rows(entries);
  if (!list.length)
    return tr(
      "Nothing learned yet. A request that works is kept, and the next time it costs nothing.",
    );
  return [
    tr("What I have learned"),
    ...list.map((one, index) =>
      tr("{n}. {app}: {request}", {
        n: index + 1,
        app: one.app || tr("This computer"),
        request: one.request,
      }),
    ),
    tr("Type “forget 2”, or “forget all”."),
  ].join("\n");
}

module.exports = { command, reply, rows };
