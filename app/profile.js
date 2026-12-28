// What the person told us about their own work on the first run: the folders
// they keep their work in and the programs they open it with, and the words
// they use for each. The planner reads this as a short list, so a request in
// his own words - «جهز فيديو النهاردة» - names a real folder and a real program
// instead of a guess.

const most = { folders: 24, programs: 24, aliases: 6 };

// Arabic is written with and without hamza, with ة or ه at the end, with ى or
// ي, and with or without diacritics. Two spellings of the same word must find
// the same folder.
function plain(text) {
  return (
    String(text ?? "")
      .normalize("NFC")
      .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      // «ال» rides on the front of a word: التقرير and تقرير are the same word.
      .replace(/(^| )ال/g, "$1")
      .trim()
  );
}

function tidy(text, limit = 64) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

// A folder or program has to be somewhere the app can open it: an absolute
// path, with no step back up the tree. A name is what he calls it.
function path(text) {
  const value = String(text ?? "").trim();
  if (!value) throw Error("no-path");
  if (/^(?:[a-z]:[\\/]|\\\\)/i.test(value) || value.startsWith("/"))
    return value.replace(/[\\/]+$/, "") || value;
  throw Error("not-absolute");
}

function entry(kind, { name, path: where, aliases = [] } = {}) {
  // The path is checked first: a folder with no name still has a last part.
  const at = path(where);
  const label = tidy(name) || tidy(at.split(/[\\/]/).pop());
  if (!label) throw Error("no-name");
  const said = []
    .concat(aliases)
    .map((one) => tidy(one))
    .filter(Boolean);
  return {
    kind,
    name: label,
    path: at,
    aliases: [...new Set(said.map(plain).filter(Boolean))]
      .filter((one) => one !== plain(label))
      .slice(0, most.aliases),
  };
}

function add(profile, kind, item) {
  const list = kind === "folder" ? "folders" : "programs";
  const one = entry(kind, item);
  const kept = (profile?.[list] || []).filter(
    (other) => plain(other.path) !== plain(one.path),
  );
  // The newest answer about a folder wins, and the list stays short enough to
  // sit in a prompt without crowding the controls.
  return {
    folders: profile?.folders || [],
    programs: profile?.programs || [],
    [list]: [one, ...kept].slice(0, most[list]),
  };
}

function remove(profile, kind, where) {
  const list = kind === "folder" ? "folders" : "programs";
  const wanted = plain(where);
  return {
    folders: profile?.folders || [],
    programs: profile?.programs || [],
    [list]: (profile?.[list] || []).filter(
      (one) => plain(one.path) !== wanted && plain(one.name) !== wanted,
    ),
  };
}

// Everything he might call one entry: its name, its aliases, and the last part
// of its path. «فيديو» alone is too common to match on, so a word under three
// letters only counts when it is the whole name.
function words(one) {
  const tail =
    String(one.path || "")
      .split(/[\\/]/)
      .pop() || "";
  const all = [one.name, tail, ...(one.aliases || [])].map(plain);
  return [...new Set(all.filter(Boolean))];
}

// His work, under the two names the machine keeps for it: he asks in Arabic for
// a folder that is called «Videos» on disk. Only the words for his own work are
// here, and a name that matches exactly always wins over one of these.
const alike = new Map();
for (const [id, names] of [
  ["video", ["فيديو", "فيديوهات", "video", "videos", "movie", "movies"]],
  ["photo", ["صوره", "صور", "photo", "photos", "picture", "pictures", "image"]],
  ["document", ["مستند", "مستندات", "document", "documents", "docs"]],
  ["download", ["تحميل", "تحميلات", "download", "downloads"]],
  ["project", ["مشروع", "مشاريع", "project", "projects"]],
  ["sound", ["صوت", "موسيقي", "music", "audio", "sound"]],
  ["screen", ["سكرين", "screenshot", "screenshots"]],
  ["work", ["شغل", "work"]],
])
  for (const name of names) alike.set(plain(name), id);

// Which of his folders and programs the request is about, best match first. A
// longer word that appears in the request beats a shorter one.
function resolve(profile, request) {
  const said = plain(request);
  const found = [];
  if (!said) return found;
  const asked = new Set(said.split(" "));
  // The kinds of work the request names, whatever the script it names them in.
  const about = new Set(
    [...asked].map((word) => alike.get(word)).filter((id) => id !== undefined),
  );
  for (const kind of ["folders", "programs"]) {
    for (const one of profile?.[kind] || []) {
      let match = null;
      for (const word of words(one)) {
        const short = word.replace(/ /g, "").length < 3;
        // «في» is a preposition in most sentences, so a short word only counts
        // as a word of its own, never as a piece of a longer one.
        if (short && !asked.has(word)) continue;
        if (!said.includes(word)) continue;
        match = { ...one, word, score: word.length };
        break;
      }
      // Nothing matched by name, so try the work itself: a folder called
      // «Videos» is what he means when he says «فيديو».
      if (!match && about.size) {
        const shared = [
          ...new Set(words(one).flatMap((word) => word.split(" "))),
        ].filter((token) => about.has(alike.get(token)));
        // Always below a name he actually said, which scores by its length.
        if (shared.length)
          match = { ...one, word: shared[0], score: shared.length };
      }
      if (match) found.push(match);
    }
  }
  return found.sort((a, b) => b.score - a.score);
}

// The list the planner reads: what it is, what he calls it, and where it is.
// Nothing here is invented; an empty profile adds no lines at all.
function describe(profile, limit = 16) {
  const lines = [];
  for (const kind of ["folders", "programs"]) {
    for (const one of profile?.[kind] || []) {
      const also = (one.aliases || []).slice(0, 3).join("، ");
      lines.push(
        `${kind === "folders" ? "folder" : "program"} «${one.name}» at ${one.path}` +
          (also ? ` (he also calls it: ${also})` : ""),
      );
    }
  }
  return lines.slice(0, limit).join("\n");
}

module.exports = { add, describe, most, plain, remove, resolve, words };
