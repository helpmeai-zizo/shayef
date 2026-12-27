const { languageCode } = require("./languages");
const { pointerMode } = require("./input-guard");
const { asked } = require("./controls/cost");

const askedKinds = [...asked];

// Settings apply one at a time, as soon as someone changes them. Each has its
// own check, so a window can't store anything else.
const flag = (value) => typeof value === "boolean";
const options = {
  voice: flag,
  autoListen: flag,
  localVoice: flag,
  slow: flag,
  shareControls: flag,
  // One call may carry several clicks whose targets are visible at once. The
  // app still proves each control is there before pressing it.
  batchedClicks: flag,
  oneWindow: flag,
  automaticUpdates: flag,
  reviewMode: (value) => ["matters", "all", "never"].includes(value),
  // The kinds of step the person answered "Always" to. Only the ones that ask
  // can be remembered, and money is never one of them.
  alwaysAsk: (value) =>
    Array.isArray(value) &&
    value.length <= 8 &&
    value.every((kind) => askedKinds.includes(kind) && kind !== "pay"),
  speed: (value) => ["", "priority", "ultrafast"].includes(value),
  pointerMode: (value) => value === pointerMode(value),
  language: (value) =>
    typeof value === "string" && languageCode(value) === value,
  preferences: (value) => typeof value === "string" && value.length <= 3000,
  show: (value) => ["bar", "dock", "both"].includes(value),
  setupStep: (value) =>
    typeof value === "string" && /^[a-z]{1,20}$/.test(value),
};
function setOption(config, name, value) {
  if (!Object.hasOwn(options, name) || !options[name](value))
    throw Error("That setting couldn’t be changed.");
  const next = { ...config, [name]: value };
  // This is their own choice now, so an update leaves it alone.
  if (name === "reviewMode") next.asksLess = true;
  return next;
}
module.exports = { setOption };
