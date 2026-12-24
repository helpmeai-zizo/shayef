// Writes the key that ships inside a private build.
//
// The key never lives in the repository: this reads it from the environment
// (a CI secret), writes app/baked-key.js, and that file is gitignored. Without
// the variable nothing is written, and the app asks for a key exactly as it
// always did. Run before packaging: node scripts/baked-key.js
const fs = require("node:fs");
const path = require("node:path");

const target = path.join(__dirname, "..", "app", "baked-key.js");
const key = (process.env.OPENSKY_GEMINI_KEY || "").trim();

if (!key) {
  fs.rmSync(target, { force: true });
  console.log("No OPENSKY_GEMINI_KEY: the build asks for a key.");
  process.exit(0);
}
if (!/^(?:AIza|AQ\.)/.test(key)) {
  console.error("OPENSKY_GEMINI_KEY does not look like a Google key.");
  process.exit(1);
}
fs.writeFileSync(
  target,
  "// Generated at build time. Never commit this file.\n" +
    "module.exports = { key: " +
    JSON.stringify(key) +
    " };\n",
  { mode: 0o600 },
);
console.log("Wrote app/baked-key.js from OPENSKY_GEMINI_KEY.");
