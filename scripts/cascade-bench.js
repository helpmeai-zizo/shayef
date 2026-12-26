// Before and after on the same everyday tasks: how many steps, how many model
// round trips, and how long the deciding takes on this machine.
//
// The model tier is a stub that returns the element the task needs. It stands
// in for a model so the counts measure the design (how often a model is asked
// at all), not a model's accuracy, which is measured on a real Windows machine.
//
//   node scripts/cascade-bench.js          the table
//   node scripts/cascade-bench.js --json   the same numbers for a test
const { decide } = require("../app/cascade");
const { tasks } = require("../bench/cascade/fixtures");
const { plain } = require("../app/cascade/text");

// The app will not choose a second point from a picture taken before a step
// changed the screen, so the model is asked again for every step that changes
// it. That is where the seconds go: one round trip per mutating step.
const mutating = (step) =>
  !["label", "line", "box", "wait", "move"].includes(step.action);

// Today every request starts with at least one model call, even the one that
// ends in no step at all.
function legacyRoundTrips(steps) {
  return Math.max(1, steps.filter(mutating).length);
}

// What the model would have been asked. Answers the element the task needs.
const stub =
  (name) =>
  async ({ controls }) => {
    const wanted = plain(name);
    const row =
      controls.find(([, , label]) => plain(label) === wanted) ||
      controls.find(([, , label]) => plain(label).includes(wanted)) ||
      controls.find(([, , label]) => wanted.includes(plain(label)));
    return row ? { ref: row[0] } : null;
  };

function sameSteps(got, want) {
  if (got.length !== want.length) return false;
  return got.every(
    (step, i) =>
      step.action === want[i].action &&
      (want[i].text === undefined || plain(step.text) === plain(want[i].text)),
  );
}

// The median of many runs, so one slow run does not become the number.
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function once(task, ask) {
  const result = await decide(task.task, task.screen, {
    ask,
    platform: "win32",
    language: "auto",
  });
  return result;
}

async function run() {
  const rows = [];
  for (const task of tasks) {
    const expected = task.steps[task.steps.length - 1]?.text || "";
    const ask = stub(task.expectName || expected);
    const first = await once(task, ask);
    const times = [];
    for (let i = 0; i < 201; i++) {
      const started = process.hrtime.bigint();
      await once(task, ask);
      times.push(Number(process.hrtime.bigint() - started) / 1e6);
    }
    const steps = first.steps || [];
    // A picture is one more round trip, with the image in it. A question is
    // one call too, and it always was.
    const asked =
      first.handoff === "look" || first.handoff === "answer" ? 1 : 0;
    const roundTrips = asked || first.roundTrips || 0;
    const correct = task.look
      ? first.handoff === "look"
      : task.answer
        ? first.handoff === "answer"
        : sameSteps(steps, task.steps);
    rows.push({
      name: task.name,
      task: task.task,
      source: first.handoff || first.source,
      steps: steps.length,
      legacySteps: task.steps.length,
      roundTrips,
      legacyRoundTrips: legacyRoundTrips(task.steps),
      localMs: median(times),
      correct,
      confirm: !!first.confirm,
    });
  }
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const totals = {
    tasks: rows.length,
    steps: sum("steps"),
    legacySteps: sum("legacySteps"),
    roundTrips: sum("roundTrips"),
    legacyRoundTrips: sum("legacyRoundTrips"),
    localMs: sum("localMs"),
    correct: rows.every((row) => row.correct),
  };
  // The measured round trip on the machine this was built for is 2-4 s.
  for (const seconds of [2, 4])
    totals["seconds" + seconds] =
      (totals.roundTrips * seconds * 1000 + totals.localMs) / 1000;
  for (const seconds of [2, 4])
    totals["legacySeconds" + seconds] = totals.legacyRoundTrips * seconds;
  return { rows, totals };
}

function table({ rows, totals }) {
  const lines = [
    ["task".padEnd(44), "by".padEnd(11), "steps", "model calls", "decide"].join(
      "  ",
    ),
  ];
  for (const row of rows)
    lines.push(
      [
        row.name.padEnd(44),
        String(row.source).padEnd(11),
        `${row.steps}/${row.legacySteps}`.padStart(5),
        `${row.roundTrips}/${row.legacyRoundTrips}`.padStart(11),
        `${row.localMs.toFixed(2)} ms`.padStart(9),
        row.correct ? "" : "  WRONG",
      ].join("  "),
    );
  lines.push("");
  lines.push(
    `steps ${totals.steps} (was ${totals.legacySteps}) · ` +
      `model calls ${totals.roundTrips} (was ${totals.legacyRoundTrips}) · ` +
      `deciding ${totals.localMs.toFixed(1)} ms for all ${totals.tasks} tasks`,
  );
  lines.push(
    `wall clock at 2 s a call: ${totals.seconds2.toFixed(1)} s (was ${totals.legacySeconds2} s) · ` +
      `at 4 s a call: ${totals.seconds4.toFixed(1)} s (was ${totals.legacySeconds4} s)`,
  );
  return lines.join("\n");
}

// The same numbers as a Markdown table, so the document cannot drift from the
// run that produced it.
function markdown({ rows, totals }) {
  const lines = [
    "| Task | Decided by | Steps | Model calls | Deciding |",
    "| --- | --- | ---: | ---: | ---: |",
  ];
  for (const row of rows)
    lines.push(
      `| ${row.task} | ${row.source} | ${row.steps} (was ${row.legacySteps}) | ` +
        `${row.roundTrips} (was ${row.legacyRoundTrips}) | ${row.localMs.toFixed(2)} ms |`,
    );
  lines.push("");
  lines.push(
    `Across ${totals.tasks} requests: **${totals.roundTrips} model calls instead of ${totals.legacyRoundTrips}**, ` +
      `and **${totals.localMs.toFixed(1)} ms** of deciding in total. ` +
      `At the 2-4 s measured for one round trip that is ` +
      `**${totals.seconds2.toFixed(1)}-${totals.seconds4.toFixed(1)} s instead of ${totals.legacySeconds2}-${totals.legacySeconds4} s**.`,
  );
  return lines.join("\n");
}

if (require.main === module)
  run().then((result) => {
    if (process.argv.includes("--json"))
      console.log(JSON.stringify(result, null, 2));
    else if (process.argv.includes("--markdown")) console.log(markdown(result));
    else console.log(table(result));
  });

module.exports = {
  legacyRoundTrips,
  markdown,
  median,
  mutating,
  run,
  sameSteps,
  table,
};
