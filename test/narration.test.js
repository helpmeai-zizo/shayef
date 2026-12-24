const test = require("node:test");
const assert = require("node:assert/strict");
const { instructions, quickInstructions } = require("../app/realtime");

// He asked to be told what it sees before it acts, in his own language.
test("both prompts ask for what the model sees before it touches anything", () => {
  for (const prompt of [instructions, quickInstructions]) {
    assert.match(
      prompt,
      /Before each desktop call, say in one short sentence, in the user's language, what you can see on the screen and what you are about to do/,
    );
  }
});

test("the instruction arrives before the first look, not after it", () => {
  for (const prompt of [instructions, quickInstructions]) {
    assert.ok(
      prompt.indexOf("what you can see on the screen") <
        prompt.indexOf("Use the latest screenshot"),
      "the sentence should come before the rest of the working instructions",
    );
  }
});
