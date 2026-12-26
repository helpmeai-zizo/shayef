// One short question, about one element, with no image: the second tier of the
// cascade. It is a plain Chat Completions request to whichever connection the
// person already chose, so it costs one round trip and a few dozen tokens
// instead of a screenshot and a whole plan.
//
// Everything here fails soft. A timeout, a refusal, a reply that is not JSON or
// a provider this file does not know all return null, and the caller carries on
// to the model with the picture exactly as it did before.
const endpoints = {
  openai: "https://api.openai.com/v1/chat/completions",
  api: "https://api.openai.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  vercel: "https://ai-gateway.vercel.sh/v1/chat/completions",
  deepseek: "https://api.deepseek.com/chat/completions",
  trustedrouter: "https://api.trustedrouter.com/v1/chat/completions",
};

// The connection this can be asked through, or "" when it cannot.
function address({ mode = "", baseUrl = "" } = {}) {
  if (mode === "custom")
    return baseUrl ? baseUrl.replace(/\/+$/, "") + "/chat/completions" : "";
  return endpoints[mode] || "";
}

const instructions = [
  "You choose one control on a Windows screen for a request.",
  'Answer with JSON only, like {"ref":"r3"}, or {"ref":null} when nothing fits.',
  "Never explain. Never choose a control that is not in the list.",
].join(" ");

function prompt(question) {
  const rows = (question.controls || [])
    .slice(0, 40)
    .map(([ref, role, name, x, y]) => [
      ref,
      role,
      String(name).slice(0, 96),
      x,
      y,
    ]);
  return [
    instructions,
    `App: ${String(question.app || "").slice(0, 96)}`,
    `Request: ${String(question.target || "").slice(0, 200)}`,
    `Kind of step: ${String(question.route || "click")}`,
    "Controls: " + JSON.stringify(rows),
  ].join("\n");
}

// The first JSON object in a reply, since a provider may wrap it in prose or a
// code fence. Null when there is none.
function parse(text) {
  const value = String(text || "");
  const start = value.indexOf("{");
  const end = value.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const found = JSON.parse(value.slice(start, end + 1));
    return typeof found?.ref === "string" ? found : { ref: null };
  } catch {
    return null;
  }
}

async function pick(
  options,
  question,
  { fetchImpl = fetch, timeout = 4000 } = {},
) {
  const url = address(options);
  if (!url || !options.key || !options.model || !question) return null;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      signal: stop.signal,
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + options.key,
      },
      body: JSON.stringify({
        model: options.model,
        temperature: 0,
        max_tokens: 40,
        messages: [{ role: "user", content: prompt(question) }],
      }),
    });
    if (!response?.ok) return null;
    const body = await response.json();
    const text = body?.choices?.[0]?.message?.content;
    return parse(text);
  } catch {
    // A refused request, a timeout or a broken body all mean the same thing
    // here: this tier could not answer, so the next one takes over.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// One plain completion, for a caller that needs words rather than an element.
// Same connection, same key handling, same soft failure.
async function complete(
  options,
  prompt,
  { fetchImpl = fetch, timeout = 20000, maxTokens = 700 } = {},
) {
  const url = address(options);
  if (!url || !options.key || !options.model) return null;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      signal: stop.signal,
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + options.key,
      },
      body: JSON.stringify({
        model: options.model,
        temperature: 0,
        max_tokens: maxTokens,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!response?.ok) return null;
    const body = await response.json();
    const text = body?.choices?.[0]?.message?.content;
    return typeof text === "string" ? text : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// A question function bound to one connection, or undefined when this
// connection cannot be asked in this way.
function asker(options, overrides) {
  if (!address(options) || !options.key) return undefined;
  return (question) => pick(options, question, overrides);
}

module.exports = { address, asker, complete, parse, pick, prompt };
