const test = require("node:test");
const assert = require("node:assert/strict");

function load(voices) {
  const spoken = [];
  let cancelled = 0;
  globalThis.speechSynthesis = {
    getVoices: () => voices,
    cancel: () => {
      cancelled++;
    },
    speak: (line) => spoken.push(line),
  };
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  delete require.cache[require.resolve("../app/speak.js")];
  require("../app/speak.js");
  return {
    spoken,
    cancelled: () => cancelled,
  };
}

test("speaks an answer with the Egyptian voice when the computer has one", () => {
  const { spoken } = load([
    { lang: "en-US", name: "English" },
    { lang: "ar-EG", name: "Microsoft Hoda" },
  ]);
  assert.equal(globalThis.hasArabicVoice(), true);
  assert.equal(globalThis.speakArabic("خلصت يا مازن"), true);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].text, "خلصت يا مازن");
  assert.equal(spoken[0].lang, "ar-EG");
  assert.equal(spoken[0].voice.name, "Microsoft Hoda");
});

test("takes another Arabic voice rather than staying silent", () => {
  const { spoken } = load([{ lang: "ar-SA", name: "Arabic" }]);
  assert.equal(globalThis.speakArabic("تمام"), true);
  assert.equal(spoken[0].lang, "ar-SA");
});

test("says nothing when there is no Arabic voice, and does not pretend", () => {
  const { spoken, cancelled } = load([{ lang: "en-US", name: "English" }]);
  assert.equal(globalThis.hasArabicVoice(), false);
  assert.equal(globalThis.speakArabic("خلصت"), false);
  assert.equal(spoken.length, 0);
  assert.equal(cancelled(), 0);
});

test("a new answer stops the one before it", () => {
  const { spoken, cancelled } = load([{ lang: "ar-EG", name: "Arabic" }]);
  globalThis.speakArabic("الأول");
  globalThis.speakArabic("التاني");
  assert.equal(cancelled(), 2);
  assert.equal(spoken.length, 2);
});

test("empty text is not spoken", () => {
  const { spoken } = load([{ lang: "ar-EG", name: "Arabic" }]);
  assert.equal(globalThis.speakArabic(""), false);
  assert.equal(spoken.length, 0);
});
