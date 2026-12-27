const test = require("node:test");
const assert = require("node:assert/strict");
const { instructions, quickInstructions } = require("../app/realtime");

// He asked to be told what it sees before it acts, in his own language. He
// also asked it to stop talking its way through every step. One line before
// the first action is the compromise: no sentence in front of every call.
test("both prompts ask for what the model sees before it acts, once", () => {
  for (const prompt of [instructions, quickInstructions]) {
    assert.match(
      prompt,
      /For one they spoke, say one short sentence about what you are about to do, once, then act/,
    );
    assert.match(prompt, /act without narrating/);
    assert.doesNotMatch(
      prompt,
      /Before each desktop call, say in one short sentence/,
    );
  }
});

test("neither prompt invites a confirmation the person did not ask for", () => {
  for (const prompt of [instructions, quickInstructions]) {
    assert.match(
      prompt,
      /Never ask them to confirm something they already asked for/,
    );
    assert.doesNotMatch(prompt, /say the plan in one short sentence/);
  }
});

test("the instruction arrives before the first look, not after it", () => {
  for (const prompt of [instructions, quickInstructions]) {
    assert.ok(
      prompt.indexOf("what you are about to do") <
        prompt.indexOf("Use the latest screenshot"),
      "the sentence should come before the rest of the working instructions",
    );
  }
});
