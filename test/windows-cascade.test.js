// The cascade against the real thing: a real window, read through Windows UI
// Automation by the app's own helper, decided by the same code the app runs.
// Windows only, and skipped everywhere else, because there is nothing to read.
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { decide } = require("../app/cascade");
const { controlMap } = require("../app/controls/map");

const windows = process.platform === "win32";

// Anywhere large enough that no control is dropped for being outside it.
const everywhere = { x: -100000, y: -100000, width: 200000, height: 200000 };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test(
  "a real Windows window is read, and the cascade presses a control in it",
  { skip: !windows && "Windows only" },
  async () => {
    // The C# helper the app uses. Building it is part of what the installer
    // build does anyway, so this proves the same binary.
    require("../scripts/windows-helper").build();
    const notepad = spawn("notepad.exe", [], { stdio: "ignore" });
    try {
      // UI Automation needs a window to exist before it can describe one.
      let snapshot = null;
      for (let i = 0; i < 12 && !snapshot?.controls?.length; i++) {
        await wait(500);
        snapshot = await require("../app/controls/windows").snapshot();
      }
      assert.ok(
        snapshot?.controls?.length,
        "UI Automation returned no controls for the window in front",
      );
      const items = controlMap(snapshot, everywhere, true);
      assert.ok(items.length, "the snapshot had controls but none were usable");
      const target = items.find(
        (item) =>
          ["button", "menuitem", "tab", "listitem", "treeitem"].includes(
            item.role,
          ) && /[\p{L}\p{N}]/u.test(item.name),
      );
      assert.ok(target, "no named control to press");

      // The same words a person would type, against the same list the app
      // passes to the cascade.
      const decided = await decide(target.name, { app: "Windows", items });
      assert.equal(decided.source, "screen", "the cascade did not answer");
      assert.equal(decided.roundTrips, 0, "it asked a model");
      assert.equal(decided.steps.length, 1);
      assert.equal(decided.steps[0].action, "click");
      assert.equal(decided.steps[0].text, target.name);
      assert.ok(decided.steps[0].x >= 0 && decided.steps[0].x <= 1000);
      assert.ok(decided.steps[0].y >= 0 && decided.steps[0].y <= 1000);
    } finally {
      notepad.kill();
    }
  },
);

test(
  "a control that is not on the screen is not guessed at",
  { skip: !windows && "Windows only" },
  async () => {
    const items = controlMap(
      { window: "a".repeat(64), controls: [] },
      everywhere,
      true,
    );
    const decided = await decide("click the quantum flux button", {
      app: "Windows",
      items,
    });
    assert.equal(decided.handoff, "look");
    assert.equal(decided.steps, undefined);
  },
);
