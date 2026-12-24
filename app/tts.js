// Google's own voice, for a spoken answer that is not part of a live session.
//
// The key is the same Google key the app already holds; the request goes only
// to Google. A failure here is never fatal: the caller falls back to the
// computer's own voice, and to silence if it has none.

const model = "gemini-3.8-flash-tts";
const endpoint = (name) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent`;

// Prebuilt Gemini voices. Kore is the one that read Egyptian Arabic back
// clearly when this was measured; keep it overridable rather than hard-coded
// into the caller.
const voice = "Kore";

async function speech(
  text,
  {
    key,
    fetch = globalThis.fetch,
    signal,
    voiceName = voice,
    name = model,
  } = {},
) {
  if (!key) throw Error("No Google key.");
  const body = {
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceName: voiceName },
    },
  };
  const response = await fetch(endpoint(name), {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw Error("Google returned " + response.status + ".");
  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) throw Error("Google sent no parts.");
  const inline = parts
    .map((part) => part?.inlineData || part?.inline_data)
    .find((part) => part?.data);
  if (!inline) throw Error("Google sent no audio.");
  return {
    mime: inline.mimeType || inline.mime_type || "audio/wav",
    data: inline.data,
  };
}

module.exports = { speech, model, voice, endpoint };
