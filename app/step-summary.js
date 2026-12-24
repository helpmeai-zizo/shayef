// What the app actually did, in his words, built from the steps that ran.
// The model may forget to say it; this cannot be skipped, because it reads
// the same steps the desktop ran. A step that failed and was then done
// another way is a workaround, not a failure.
const { isolate } = require("./i18n");

const short = (text, limit = 40) =>
  text.length > limit ? text.slice(0, limit - 1).trimEnd() + "…" : text;

const shapes = {
  cube: "مكعب",
  circle: "دايرة",
  cylinder: "أسطوانة",
  sphere: "كرة",
  cone: "مخروط",
  plane: "مستوى",
  torus: "حلقة",
};
const name = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : "المجسم";

// A Blender operation is not a click: what happened is what bpy said it made.
function blenderSaid(args, form) {
  const a = args || {};
  const did = form === "done";
  switch (a.op) {
    case "add_primitive":
      return did
        ? `عملت ${shapes[a.kind] || "مجسم"} في بلندر`
        : `أعمل ${shapes[a.kind] || "مجسم"} في بلندر`;
    case "transform":
      return did ? `حرّكت ${name(a.name)}` : `أحرّك ${name(a.name)}`;
    case "rename":
      return did
        ? `غيّرت اسم ${name(a.name)} لـ ${name(a.to)}`
        : `أغيّر اسم ${name(a.name)}`;
    case "material_color":
      return did ? `لوّنت ${name(a.name)}` : `ألوّن ${name(a.name)}`;
    case "save_copy":
      return did ? `حفظت نسخة اسمها ${name(a.name)}` : `أحفظ نسخة`;
    default:
      return "";
  }
}

const app = (step) =>
  short(String(step.app || step.name || step.text || "").trim(), 30) ||
  "التطبيق";

// Only what a person would say out loud. Marking the screen, moving the
// pointer and looking at a region are not things he asked for.
function said(step) {
  const s = step || {};
  if (s.blender) return blenderSaid(s.blender, "done");
  const text = typeof s.text === "string" ? s.text.trim() : "";
  switch (s.action) {
    case "open":
      return `فتحت ${app(s)}`;
    case "click":
    case "click_control":
      return text ? `دوست على «${short(text)}»` : "دوست على الشاشة";
    case "double_click":
      return text ? `دوست مرتين على «${short(text)}»` : "دوست مرتين";
    case "right_click":
      return text
        ? `فتحت قائمة الضغط باليمين على «${short(text)}»`
        : "فتحت قائمة الضغط باليمين";
    case "type":
      return text ? `كتبت «${short(text)}»` : "كتبت";
    case "press":
    case "key":
      return text ? `دوست ${short(text, 20)}` : "دوست زرار";
    case "scroll":
      return "نزلت الشاشة";
    case "wait":
      return "استنيت";
    case "copy_region":
      return "نسخت جزء من الشاشة";
    case "record":
      return "سجلت فيديو";
    case "paste":
      return "لصقت";
    default:
      return "";
  }
}

// The same step as something he tried. Arabic needs the verb in this form
// after "جرّبت", so a failed step reads as an attempt, not as a broken
// sentence.
function trying(step) {
  const s = step || {};
  if (s.blender) return blenderSaid(s.blender, "trying");
  const text = typeof s.text === "string" ? s.text.trim() : "";
  switch (s.action) {
    case "open":
      return `أفتح ${app(s)}`;
    case "click":
    case "click_control":
      return text ? `أدوس على «${short(text)}»` : "أدوس على الشاشة";
    case "double_click":
      return text ? `أدوس مرتين على «${short(text)}»` : "أدوس مرتين";
    case "right_click":
      return text
        ? `أفتح قائمة اليمين على «${short(text)}»`
        : "أفتح قائمة اليمين";
    case "type":
      return text ? `أكتب «${short(text)}»` : "أكتب";
    case "press":
    case "key":
      return text ? `أدوس ${short(text, 20)}` : "أدوس زرار";
    case "scroll":
      return "أنزل الشاشة";
    case "wait":
      return "أستنى";
    case "copy_region":
      return "أنسخ جزء من الشاشة";
    case "record":
      return "أسجل فيديو";
    case "paste":
      return "ألصق";
    default:
      return "";
  }
}

// steps: the call that ran. outcome: "done" or "failed".
function record(log, steps, outcome) {
  const list = (Array.isArray(steps) ? steps : [steps]).filter(Boolean);
  const lines = list.map(outcome === "failed" ? trying : said).filter(Boolean);
  if (lines.length) log.push({ lines, outcome });
  return log;
}

function render(log) {
  const entries = (log || []).filter((entry) => entry?.lines?.length);
  if (!entries.length) return "";
  const out = [];
  let walled = false;
  for (const [index, entry] of entries.entries()) {
    const later = entries.slice(index + 1).some((e) => e.outcome === "done");
    for (const line of entry.lines) {
      if (entry.outcome === "failed" && later) {
        out.push(`جرّبت ${line}، ما نفعش، وعملتها بطريقة تانية`);
        walled = true;
      } else if (entry.outcome === "failed") out.push(`جرّبت ${line}، ما نفعش`);
      else out.push(line);
    }
  }
  if (!out.length) return "";
  const head = walled ? "ده اللي عملته، وجربت أكتر من طريق:" : "ده اللي عملته:";
  return [head, ...out.map((line) => "- " + line)].join("\n");
}

// The summary is Arabic; any Latin name inside it is isolated so it reads
// in order. Empty string when nothing ran.
function summary(log) {
  return isolate(render(log));
}

// One short sentence for the wall itself, spoken once. Built from the step
// that failed, so it says what he tried, not a generic apology.
function wall(steps, error) {
  const list = (Array.isArray(steps) ? steps : [steps]).filter(Boolean);
  const line = list.map(trying).find(Boolean);
  const why = String(error?.message || "").trim();
  if (line) return isolate(`مش قادر ${line}، بجرب طريق تاني.`);
  return isolate(
    why ? `حصلت مشكلة: ${why}، بجرب طريق تاني.` : "بجرب طريق تاني.",
  );
}

module.exports = { record, render, summary, wall, said, trying };
