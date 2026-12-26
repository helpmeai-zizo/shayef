// Words, not screenshots. Everything the cascade decides with no model call
// starts here: the request is cut into the words that name a thing, and a
// control's label is cut the same way, so the two can be compared.

// Egyptian Arabic and English both arrive in the same bar, often in one
// sentence. Keep both sets of polite words and verbs out of the comparison.
const filler = new RegExp(
  "^(?:" +
    [
      "please",
      "kindly",
      "now",
      "just",
      "hey",
      "ok",
      "okay",
      "so",
      "and",
      "then",
      "can you",
      "could you",
      "would you",
      "i want you to",
      "i need you to",
      "go ahead and",
      "من فضلك",
      "لو سمحت",
      "بليز",
      "بس",
      "كده",
      "طيب",
      "يعني",
      "عايزك",
      "عاوزك",
      "ممكن",
      "يلا",
      "و",
      "ثم",
    ].join("|") +
    ")\\b\\s*",
  "iu",
);

// A quoted string is what the person wants typed or searched for. It wins over
// every other reading of the sentence, as it does in skyfall.
const quotes = [
  /"([^"]{1,500})"/,
  /“([^”]{1,500})”/,
  /«([^»]{1,500})»/,
  /'([^']{1,500})'/,
  /`([^`]{1,500})`/,
];

function quoted(text) {
  for (const pattern of quotes) {
    const found = pattern.exec(text);
    if (found?.[1])
      return { text: found[1], around: text.replace(pattern, " ") };
  }
  return null;
}

// Arabic letters that people type interchangeably. Unifying them is what lets
// «اعدادات» find a button the app calls «الإعدادات».
function foldLetters(value) {
  return value
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي");
}

function plain(value) {
  return foldLetters(String(value ?? ""))
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, "'")
    .replace(/[.،,؛;:!?؟]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// "The Save button" and "Save" have to compare equal, and so do "حفظ" and
// "زر حفظ". Role words name what kind of thing to press, not which one.
const roleWords = new RegExp(
  "\\b(?:" +
    [
      "the",
      "a",
      "an",
      "button",
      "link",
      "tab",
      "checkbox",
      "check box",
      "box",
      "field",
      "menu",
      "menu item",
      "item",
      "option",
      "toggle",
      "switch",
      "icon",
      "label",
      "entry",
      "row",
      "cell",
      "زر",
      "زرار",
      "الزرار",
      "الزر",
      "لينك",
      "تاب",
      "خانة",
      "خانه",
      "خانة الكتابة",
      "قائمة",
      "خيار",
      "اوبشن",
      "مفتاح",
      "سويتش",
    ].join("|") +
    ")\\b",
  "giu",
);

function withoutRoleWords(value) {
  return plain(value).replace(roleWords, " ").replace(/\s+/g, " ").trim();
}

// Crude on purpose. A label list is short and the words are known; a real
// stemmer would add dependencies for no gain here.
function stem(word) {
  let value = word;
  if (/^ال/.test(value) && value.length > 4) value = value.slice(2);
  value = value.replace(/(?:ين|ون|ات|ها|هم|نا|ك|ه)$/u, "");
  if (value.length > 4) value = value.replace(/(?:ing|ed|es|s)$/, "");
  return value;
}

function tokens(value) {
  return plain(value)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1)
    .map(stem)
    .filter(Boolean);
}

// Different apps call the same control different things, and people use a
// third word for it. Each group is one meaning.
const groups = [
  ["ok", "okay", "confirm", "yes", "done", "تمام", "موافق", "اوك", "ماشي"],
  ["cancel", "close", "dismiss", "no", "الغاء", "اقفال", "قفل", "لا", "خروج"],
  ["save", "store", "keep", "حفظ", "احفظ", "تخزين"],
  ["delete", "remove", "trash", "erase", "حذف", "امسح", "مسح", "شيل"],
  ["search", "find", "look up", "بحث", "ابحث", "دور", "لاقي"],
  ["settings", "preferences", "options", "اعدادات", "ضبط", "خيارات"],
  ["files", "explorer", "folder", "files app", "ملفات", "مستكشف", "مجلد"],
  ["open", "launch", "start", "run", "افتح", "شغل", "ابدأ"],
  ["back", "previous", "رجوع", "ارجع", "السابق"],
  ["next", "forward", "التالي", "قدم"],
  ["on", "enable", "turn on", "شغل", "فعل", "تشغيل"],
  ["off", "disable", "turn off", "اقفل", "عطل", "ايقاف"],
  ["new", "create", "add", "جديد", "انشا", "ضيف"],
  ["send", "submit", "post", "ارسال", "ابعت"],
  ["download", "تحميل", "نزل"],
  ["upload", "رفع", "ارفع"],
  ["copy", "نسخ", "انسخ"],
  ["paste", "لصق", "الصق"],
  ["edit", "تعديل", "عدل"],
  ["view", "عرض", "شوف"],
  ["help", "مساعدة", "ساعدني"],
];
const meaning = new Map();
for (const [index, group] of groups.entries())
  for (const word of group) meaning.set(plain(word), index);
const canonical = (word) => {
  const value = plain(word);
  const at = meaning.get(value);
  return at === undefined ? stem(value) : "g" + at;
};

// How much of what was asked for appears in a label, and how much of the label
// is extra. Both matter: "Save" should not beat "Save as" for "save", and
// "Save as" should not beat "Save" either.
function overlap(query, label) {
  const want = tokens(query).map(canonical);
  const have = new Set(tokens(label).map(canonical));
  if (!want.length || !have.size) return 0;
  let found = 0;
  for (const word of want) if (have.has(word)) found++;
  return found / want.length;
}

// Where two candidates are close, the longer shared word wins: "Bluetooth"
// over "Blue" for a request that said Bluetooth.
function shared(query, label) {
  const want = new Set(tokens(query).map(canonical));
  let best = 0;
  for (const word of tokens(label))
    if (want.has(canonical(word))) best = Math.max(best, word.length);
  return best;
}

// A request is often several requests: "open Settings and turn on Bluetooth".
const connectors = /\s*(?:,|;|then|and then|and|،|ثم|وبعدين|و بعدين|و)\s+/u;

function segments(value) {
  const text = String(value ?? "").trim();
  if (!text) return [];
  // Split only where both halves can stand alone, so "Save as" and "cut and
  // paste" stay whole. A connector with fewer than two words after it is part
  // of the name.
  const parts = text.split(connectors).filter((part) => part.trim());
  return parts.length > 1 ? parts : [text];
}

function stripFiller(value) {
  let text = plain(value);
  for (let i = 0; i < 4; i++) {
    const next = text.replace(filler, "").trim();
    if (next === text) break;
    text = next;
  }
  return text;
}

module.exports = {
  canonical,
  foldLetters,
  overlap,
  plain,
  quoted,
  segments,
  shared,
  split,
  stem,
  stripFiller,
  tokens,
  withoutRoleWords,
};

// A request is often several requests. Splitting is conservative on purpose:
// a wrong split types half a sentence into the wrong place, so only a
// connector that clearly separates two orders counts, never inside quotes, and
// "and" only when what follows starts with something to do.
const strongConnector =
  /\s+(?:then|and then|after that)\s+|\s*(?:،|,)?\s*(?:ثم|وبعدين|بعد كده)\s+/iu;
const weakConnector = /\s+and\s+/giu;
const beginsAction =
  /^(?:open|launch|start|click|tap|press|type|write|enter|scroll|go|close|switch|turn|select|choose|search|find|افتح|اضغط|دوس|اكتب|انزل|اقفل|شغل|روح|اختار|ابحث)/iu;

function split(task) {
  const text = String(task ?? "").trim();
  if (!text || quoted(text)) return null;
  const strong = strongConnector.exec(text);
  if (strong) {
    const first = text.slice(0, strong.index).trim();
    const rest = text.slice(strong.index + strong[0].length).trim();
    if (first && rest) return [first, rest];
  }
  weakConnector.lastIndex = 0;
  let match;
  while ((match = weakConnector.exec(text))) {
    const first = text.slice(0, match.index).trim();
    const rest = text.slice(match.index + match[0].length).trim();
    if (first.split(/\s+/).length > 1 && rest && beginsAction.test(rest))
      return [first, rest];
  }
  return null;
}
