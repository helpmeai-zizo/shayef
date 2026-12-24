// Render the real bar.html with the real styles, once left-to-right and once
// right-to-left, so the Arabic layout can be looked at instead of assumed.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.disableHardwareAcceleration();

const out = process.argv[2] || "/workspace/shots";
const shots = [
  { file: "bar-en.png", lang: "en", dir: "ltr", placeholder: "Ask Opensky…" },
  { file: "bar-ar.png", lang: "ar", dir: "rtl", placeholder: "عايز تعمل إيه؟" },
];

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({
    width: 380,
    height: 150,
    show: false,
    backgroundColor: "#8f959d",
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, "app/bar.html"));
  for (const shot of shots) {
    await win.webContents.executeJavaScript(`
      document.documentElement.lang = ${JSON.stringify(shot.lang)};
      document.documentElement.dir = ${JSON.stringify(shot.dir)};
      document.body.style.background = "#9aa0a8";
      document.body.style.padding = "24px";
      document.getElementById("prompt").placeholder = ${JSON.stringify(shot.placeholder)};
      document.getElementById("prompt").value = "";
      true;
    `);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, shot.file), image.toPNG());
    console.log("wrote", path.join(out, shot.file));
  }
  app.quit();
});
