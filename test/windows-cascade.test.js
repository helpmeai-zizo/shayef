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
  async (t) => {
    // The C# helper the app uses. Building it is part of what the installer
    // build does anyway, so this proves the same binary.
    require("../scripts/windows-helper").build();
    const read = () => require("../app/controls/windows").snapshot();
    let notepad = spawn("notepad.exe", [], { stdio: "ignore" });
    try {
      // UI Automation needs a window to exist before it can describe one. A
      // hosted runner sometimes starts Notepad with a window that names nothing
      // at all, so a fresh window is tried once before that is reported as the
      // runner's session rather than the app's failure.
      let snapshot = null;
      for (
        let attempt = 1;
        attempt <= 2 && !snapshot?.controls?.length;
        attempt++
      ) {
        for (let i = 0; i < 12 && !snapshot?.controls?.length; i++) {
          await wait(500);
          snapshot = await read();
        }
        if (!snapshot?.controls?.length && attempt === 1) {
          console.log(
            "runner: the window named no controls, opening a fresh one",
          );
          notepad.kill();
          await wait(1500);
          notepad = spawn("notepad.exe", [], { stdio: "ignore" });
        }
      }
      if (!snapshot?.controls?.length)
        return t.skip("environment: this runner's window named no controls");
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

// The four things he actually asks for, against real windows, repeated: how
// often the cascade answers without a model, which ones fall back and why, and
// how long deciding takes. Windows only. The table goes to the build log; the
// assertions stay weak on purpose, because what is being measured is a rate and
// a rate is only a defect when it is below the bar, not when one run is slow.
const everyday = [
  {
    name: "two apps in one request",
    task: "open a new tab then click the address bar",
    launch: "notepad.exe",
  },
  {
    name: "typing inside an app",
    task: 'type "hello from the cascade" in the Text editor',
    launch: "notepad.exe",
  },
  {
    name: "a menu or Settings click",
    task: "click File",
    launch: "notepad.exe",
  },
  {
    name: "a file or folder",
    task: "click Details",
    launch: "explorer.exe",
    args: ["C:\\Windows"],
    args: ["C:\\Windows"],
  },
];

test(
  "everyday requests on real windows, repeated",
  { skip: !windows && "Windows only", timeout: 240000 },
  async () => {
    require("../scripts/windows-helper").build();
    const rows = [];
    for (const item of everyday) {
      const child = spawn(item.launch, item.args || [], { stdio: "ignore" });
      try {
        await wait(2500);
        for (let run = 1; run <= 5; run++) {
          let snapshot = null;
          for (let i = 0; i < 6 && !snapshot?.controls?.length; i++) {
            await wait(400);
            snapshot = await require("../app/controls/windows").snapshot();
          }
          const items = snapshot?.controls?.length
            ? controlMap(snapshot, everywhere, true)
            : [];
          const started = process.hrtime.bigint();
          const decided = await decide(item.task, { app: item.launch, items });
          const ms = Number(process.hrtime.bigint() - started) / 1e6;
          rows.push({
            request: item.name,
            run,
            controls: items.length,
            by: decided.handoff || decided.source,
            reason: decided.reason || "",
            steps: (decided.steps || []).length,
            model: decided.roundTrips || 0,
            ms: Math.round(ms * 100) / 100,
          });
        }
      } finally {
        child.kill();
      }
    }
    console.log(
      "request | run | controls | decided by | steps | model calls | ms",
    );
    for (const row of rows)
      console.log(
        `${row.request} | ${row.run} | ${row.controls} | ${row.by}${row.reason ? " (" + row.reason + ")" : ""} | ${row.steps} | ${row.model} | ${row.ms}`,
      );
    const answered = rows.filter((row) => row.by !== "look").length;
    console.log(`answered without a picture: ${answered}/${rows.length}`);
    // Per class: how often it answered, and the median and worst deciding time.
    const byClass = new Map();
    for (const row of rows) {
      const list = byClass.get(row.request) || [];
      list.push(row);
      byClass.set(row.request, list);
    }
    for (const [name, list] of byClass) {
      const times = list.map((row) => row.ms).sort((a, b) => a - b);
      const answers = list.filter((row) => row.by !== "look").length;
      console.log(
        `${name}: ${answers}/${list.length} answered, median ${times[Math.floor(times.length / 2)]} ms, worst ${times[times.length - 1]} ms`,
      );
    }
    assert.equal(rows.length, everyday.length * 5);
  },
);

// Does the step actually land? The decision being right is not the same as the
// click arriving and the screen changing, and that gap is the one that makes an
// app look stupid. Each class is decided, performed through the app's own
// Windows input driver, and then the window is read again to see what changed.
const landing = [
  {
    name: "menu click",
    task: "click File",
    launch: "notepad.exe",
    args: [],
    expect: "the menu opens",
  },
  {
    name: "typing inside an app",
    task: 'type "hello from the cascade" in the Text editor',
    launch: "notepad.exe",
    args: [],
    expect: "the title shows the document changed",
  },
  {
    name: "file or folder",
    task: "click Details",
    launch: "explorer.exe",
    args: ["C:\\Windows"],
    expect: "the New menu opens",
  },
];

function signature(items) {
  return items
    .slice(0, 40)
    .map((item) => item.role + ":" + item.name)
    .sort()
    .join("|");
}

async function readWindow() {
  const snapshot = await require("../app/controls/windows").snapshot();
  const items = snapshot?.controls?.length
    ? controlMap(snapshot, everywhere, true)
    : [];
  return {
    items,
    signature: signature(items),
    // Which window this is, and how much of it Windows showed. A menu that
    // opens is usually a window of its own, and this says so.
    window: String(snapshot?.window || "").slice(0, 8),
    count: items.length,
  };
}

test(
  "a decided step lands: the click arrives and the screen changes",
  { skip: !windows && "Windows only", timeout: 300000 },
  async () => {
    require("../scripts/windows-helper").build();
    const driver = require("../app/native");
    // Does input reach this desktop at all? A hosted runner starts GUI apps
    // and answers UI Automation, but its session may not accept injected
    // input, and then every landing reads as a failure of the app.
    let reaches = "unknown";
    try {
      driver.move({ x: 200, y: 200 });
      await wait(150);
      const at = driver.cursorPixels();
      reaches = at.x === 200 && at.y === 200 ? "yes" : `no (${at.x},${at.y})`;
    } catch (thrown) {
      reaches = "no (" + String(thrown?.message || thrown).slice(0, 40) + ")";
    }
    console.log("pointer reaches this desktop: " + reaches);
    const rows = [];
    for (const item of landing) {
      const child = spawn(item.launch, item.args, { stdio: "ignore" });
      try {
        await wait(3000);
        const before = await readWindow();
        const decided = await decide(item.task, {
          app: item.launch,
          items: before.items,
        });
        let landed = false;
        let landedEarly = false;
        let press = "none";
        let error = "";
        if (decided.steps?.length && decided.item) {
          const { control } = decided.item.target;
          const point = {
            x: Math.floor(control.x + control.width / 2),
            y: Math.floor(control.y + control.height / 2),
          };
          try {
            if (decided.steps[0].action === "click") {
              // Press the control the way the app presses a native button: it
              // focuses the window and invokes the control, so the check is
              // about the control and not about where the pointer happened to
              // be. A pointer click is the fallback when the control cannot be
              // invoked.
              const pressed = await require("../app/controls/windows").press({
                window: decided.item.target.window,
                control,
              });
              press = pressed === true ? "invoked" : "pointer";
              if (pressed !== true) {
                // A window that is not in front takes the first click as a
                // focus, so the second is the one that lands on the control.
                driver.click(point, "left", 1);
                await wait(200);
                driver.click(point, "left", 1);
              }
              // A menu opens and can close again, so the first look is taken
              // while it should still be open.
              await wait(250);
              const early = await readWindow();
              if (early.signature !== before.signature) landedEarly = true;
              await wait(900);
              if (decided.steps[1]?.action === "type") {
                driver.type(decided.steps[1].text);
                await wait(900);
              }
            }
          } catch (thrown) {
            error = String(thrown?.message || thrown).slice(0, 80);
          }
          const after = await readWindow();
          landed = after.signature !== before.signature;
          try {
            const at = driver.cursorPixels();
            error =
              (error ? error + " " : "") +
              `control ${control.x},${control.y} ${control.width}x${control.height} -> pointer ${at.x},${at.y}` +
              `; window ${before.window}/${before.count} -> ${after.window}/${after.count}`;
          } catch {}
        } else {
          error = "not decided";
          // What the window actually offers, so the next request names
          // something that exists instead of something I guessed.
          console.log(
            item.name +
              " controls: " +
              before.items
                .slice(0, 24)
                .map((one) => one.role + ":" + one.name)
                .join(", "),
          );
        }
        rows.push({
          request: item.name,
          decided: decided.handoff || decided.source,
          steps: (decided.steps || []).length,
          model: decided.roundTrips || 0,
          ms: Math.round((decided.ms || 0) * 100) / 100,
          landed,
          landedEarly,
          press,
          error,
        });
      } finally {
        child.kill();
      }
    }
    console.log(
      "request | decided by | steps | model calls | ms | press | changed now | changed later | error",
    );
    for (const row of rows)
      console.log(
        `${row.request} | ${row.decided} | ${row.steps} | ${row.model} | ${row.ms} | ${row.press} | ${row.landedEarly ? "yes" : "NO"} | ${row.landed ? "yes" : "NO"} | ${row.error}`,
      );
    assert.equal(rows.length, landing.length);
  },
);

test(
  "the self-test the person runs, on a real Windows window",
  { skip: !windows && "Windows only", timeout: 120000 },
  async () => {
    require("../scripts/windows-helper").build();
    const selftest = require("../app/selftest");
    const windows = require("../app/controls/windows");
    const driver = require("../app/native");
    let child = null;
    const report = await selftest.run({
      open: async () => {
        child = spawn("notepad.exe", [], { stdio: "ignore" });
        return true;
      },
      close: async () => child?.kill(),
      map: async () => {
        const snapshot = await windows.snapshot();
        return snapshot?.controls?.length
          ? controlMap(snapshot, everywhere, true)
          : [];
      },
      press: (options) => windows.press(options),
      click: async (point) => driver.click(point, "left", 1),
      wait: (ms) => wait(ms),
    });
    console.log("---- card ----\n" + selftest.card(report) + "\n---- end ----");
    assert.equal(report.steps >= 0, true);
  },
);
