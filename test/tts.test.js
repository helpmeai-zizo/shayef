const test = require("node:test");
const assert = require("node:assert/strict");
const { speech, endpoint, model } = require("../app/tts");

function fakeFetch(reply) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return reply();
  };
  return { fetch, calls };
}

const audio = (data = "UklGRg==", mime = "audio/wav") => ({
  ok: true,
  status: 200,
  json: async () => ({
    candidates: [
      {
        content: {
          parts: [{ inlineData: { mimeType: mime, data } }],
        },
      },
    ],
  }),
});

test("asks Google for audio in the voice the app chose", async () => {
  const { fetch, calls } = fakeFetch(() => audio());
  const result = await speech("خلصت يا مازن", { key: "k", fetch });
  assert.equal(result.mime, "audio/wav");
  assert.equal(result.data, "UklGRg==");
  assert.equal(calls[0].url, endpoint(model));
  assert.equal(calls[0].options.headers["x-goog-api-key"], "k");
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.generationConfig.responseModalities, ["AUDIO"]);
  assert.equal(body.generationConfig.speechConfig.voiceName, "Kore");
  assert.equal(body.contents[0].parts[0].text, "خلصت يا مازن");
});

test("a refusal is an error, so the caller can fall back to the computer's voice", async () => {
  const { fetch } = fakeFetch(() => ({
    ok: false,
    status: 429,
    json: async () => ({}),
  }));
  await assert.rejects(() => speech("تمام", { key: "k", fetch }), /429/);
});

test("an answer with no audio is an error, never silence pretending to be speech", async () => {
  const { fetch } = fakeFetch(() => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: "no audio" }] } }],
    }),
  }));
  await assert.rejects(() => speech("تمام", { key: "k", fetch }), /no audio/);
});

test("no key means no request", async () => {
  const { fetch, calls } = fakeFetch(() => audio());
  await assert.rejects(
    () => speech("تمام", { key: "", fetch }),
    /No Google key/,
  );
  assert.equal(calls.length, 0);
});
