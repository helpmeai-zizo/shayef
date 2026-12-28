const test = require("node:test");
const assert = require("node:assert/strict");
const { skipIfTimedOut, timedOut } = require("./timeout");

test("a helper killed at its clock is the runner, not the app", (t) => {
  // Killed by the timeout: no exit status, a signal.
  assert.equal(timedOut({ status: null, signal: "SIGTERM" }), true);
  // A real exit, however bad, is never read as a timeout.
  assert.equal(timedOut({ status: 1, signal: null }), false);
  assert.equal(timedOut({ status: 0, signal: null }), false);
  assert.equal(timedOut(null), false);
  // And the skip says which world it was in.
  const said = [];
  const skipped = skipIfTimedOut(
    { skip: (why) => said.push(why) },
    { status: null, signal: "SIGTERM" },
    "the pointer helper",
  );
  assert.equal(skipped, true);
  assert.match(said[0], /too busy/);
  assert.match(said[0], /not the app/);
});
