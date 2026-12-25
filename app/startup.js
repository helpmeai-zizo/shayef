// How long the app takes to become usable, measured where he runs it.
// Electron's own load is part of the wait he feels, so the clock starts with
// the process, not with this file.
const limits = { kept: 20 };

// Electron starts counting with the main process, a little after the click.
function sinceBoot(uptime) {
  return Math.max(0, Math.round(uptime * 1000));
}

function entry({ version, stage, ms, at = new Date().toISOString() }) {
  return { at, version, stage, ms: Math.max(0, Math.round(ms)) };
}

function remember(list, record) {
  const kept = Array.isArray(list) ? list.slice(-(limits.kept - 1)) : [];
  return [...kept, record];
}

module.exports = { sinceBoot, entry, remember, limits };
