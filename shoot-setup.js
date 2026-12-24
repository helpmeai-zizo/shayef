// Try to render the real setup screen with the real styles, in Arabic.
// setup.js builds its pages from the app's IPC, so this may come back empty;
// if it does, that is the answer and a harness is needed.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.disableHardwareAcceleration();

const out = process.argv[2] || "/workspace/shots";

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    backgroundColor: "#0d1b2a",
    webPreferences: { offscreen: true },
  });
  const errors = [];
  win.webContents.on("console-message", (_e, _level, message) =>
    errors.push(message),
  );
  await win.loadFile(path.join(__dirname, "app/setup.html"));
  await new Promise((resolve) => setTimeout(resolve, 800));
  const state = await win.webContents.executeJavaScript(`
    (() => {
      try { if (typeof setUiLanguage === "function") setUiLanguage("ar"); } catch (error) { return "setUiLanguage: " + error.message; }
      return {
        dir: document.documentElement.dir,
        view: (document.getElementById("view") || {}).childElementCount || 0,
        text: (document.getElementById("view") || {}).innerText?.slice(0, 200) || "",
      };
    })()
  `);
  console.log("state:", JSON.stringify(state));
  console.log("console:", errors.slice(0, 3).join(" | ").slice(0, 300));
  await new Promise((resolve) => setTimeout(resolve, 500));
  const image = await win.webContents.capturePage();
  fs.writeFileSync(path.join(out, "setup-ar.png"), image.toPNG());
  console.log("wrote", path.join(out, "setup-ar.png"));
  app.quit();
});
