const test = require("node:test");
const assert = require("node:assert/strict");
const { sinceBoot, entry, remember, limits } = require("../app/startup");

test("the clock starts at the process, not at the first line of ours", () => {
  // The main process has been up 9.5 s, so he has been waiting 9500 ms.
  assert.equal(sinceBoot(9.5), 9500);
  assert.equal(sinceBoot(0.004), 4);
  assert.equal(sinceBoot(-1), 0, "a clock that disagrees never goes negative");
});

test("a record keeps the version, the stage and whole milliseconds", () => {
  assert.deepEqual(
    entry({
      version: "0.9.12",
      stage: "bar",
      ms: 1840.6,
      at: "2026-12-25T10:00:00.000Z",
    }),
    {
      at: "2026-12-25T10:00:00.000Z",
      version: "0.9.12",
      stage: "bar",
      ms: 1841,
    },
  );
});

test("only the newest launches are kept", () => {
  let list = [];
  for (let i = 0; i < limits.kept + 5; i++)
    list = remember(list, entry({ version: "1", stage: "bar", ms: i }));
  assert.equal(list.length, limits.kept);
  assert.equal(list.at(-1).ms, limits.kept + 4);
  assert.equal(list[0].ms, 5);
  assert.equal(
    remember(null, entry({ version: "1", stage: "bar", ms: 1 })).length,
    1,
  );
});
