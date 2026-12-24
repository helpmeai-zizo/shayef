const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const baked = path.join(root, "app", "baked-key.js");

function freshProviders() {
  delete require.cache[require.resolve("../app/providers")];
  delete require.cache[require.resolve("../app/baked-key")];
  return require("../app/providers");
}

const storage = { decryptString: () => "saved-key" };

test("the generated key file is ignored by git, so it can never be committed", () => {
  // check-ignore exits non-zero when the path is not ignored.
  assert.doesNotThrow(() =>
    execFileSync("git", ["check-ignore", "-q", "app/baked-key.js"], {
      cwd: root,
      stdio: "ignore",
    }),
  );
});

test("a baked key is used only when nothing else supplies one", () => {
  fs.writeFileSync(
    baked,
    "module.exports = { key: " + JSON.stringify("AIza-baked") + " };\n",
  );
  try {
    const { readKey } = freshProviders();
    assert.equal(readKey("google", {}, storage, {}), "AIza-baked");
    // Someone's own key always wins over the one that came with the build.
    assert.equal(
      readKey("google", { geminiSecret: "stored" }, storage, {}),
      "saved-key",
    );
    // And the environment wins over both.
    assert.equal(
      readKey("google", { geminiSecret: "stored" }, storage, {
        GEMINI_API_KEY: "from-env",
      }),
      "from-env",
    );
  } finally {
    fs.rmSync(baked, { force: true });
  }
});

test("a baked key shows as a key already there, so setup does not ask again", () => {
  fs.writeFileSync(
    baked,
    "module.exports = { key: " + JSON.stringify("AIza-baked") + " };\n",
  );
  try {
    const { credentials } = freshProviders();
    assert.equal(credentials({}, {}).google.saved, true);
    assert.equal(credentials({}, {}).gemini.saved, true);
  } finally {
    fs.rmSync(baked, { force: true });
  }
});

test("without a baked key the app asks for one, as before", () => {
  fs.rmSync(baked, { force: true });
  const { readKey } = freshProviders();
  assert.equal(readKey("google", {}, storage, {}), "");
});

test("a baked key is the connection the build starts with", () => {
  fs.writeFileSync(
    baked,
    "module.exports = { key: 'AQ.test-key-from-the-build' };\n",
  );
  const { availableKey, credentials, readKey } = freshProviders();
  // Without this the app falls back to ChatGPT and asks for a key in setup.
  assert.equal(availableKey({}), "gemini");
  assert.equal(credentials({}).gemini.saved, true);
  assert.equal(
    readKey("gemini", {}, { decryptString: () => "" }),
    "AQ.test-key-from-the-build",
  );
  fs.rmSync(baked, { force: true });
  assert.equal(freshProviders().availableKey({}), undefined);
});
