// A fingerprint of the screen, cheap enough to take every second. Comparing
// two of these is how the live view decides that nothing moved without
// encoding a whole picture first: the encode is what costs, not the look.
const prime = 16777619;
function hashBytes(bytes) {
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, prime);
  }
  // A short, stable string: the same pixels give the same one.
  return (hash >>> 0).toString(36);
}
// Grey out and fold the pixels into one value. Two screens that differ only
// by a colour nobody could see still differ here, which is what we want: a
// missed change is worse than an extra picture.
function hashPixels(pixels) {
  // Every channel, unfurled: folding to grey loses exactly the small changes
  // we are here to catch.
  return hashBytes(pixels);
}
// A text cursor blinks. That is a change nobody needs a new picture for, and
// on a live session it would cost one picture a second forever. Two screens
// are the same for our purposes when everything outside one narrow, short
// vertical strip is identical: that is what a caret looks like.
function caretOnly(previous, next, width, height) {
  if (!previous || !next || previous.length !== next.length || !width)
    return false;
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = (row * width + column) * 4;
      if (
        previous[at] === next[at] &&
        previous[at + 1] === next[at + 1] &&
        previous[at + 2] === next[at + 2]
      )
        continue;
      if (column < left) left = column;
      if (column > right) right = column;
      if (row < top) top = row;
      if (row > bottom) bottom = row;
    }
  }
  if (right < 0) return true;
  return right - left <= 2 && bottom - top <= 34;
}

// Where two screens differ, in the small buffer's pixels, with how much of the
// frame that is. A small change can be sent as a picture of that part alone.
function changedRect(previous, next, width, height) {
  if (!previous || !next || previous.length !== next.length || !width)
    return null;
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = (row * width + column) * 4;
      if (
        previous[at] === next[at] &&
        previous[at + 1] === next[at + 1] &&
        previous[at + 2] === next[at + 2]
      )
        continue;
      if (column < left) left = column;
      if (column > right) right = column;
      if (row < top) top = row;
      if (row > bottom) bottom = row;
    }
  }
  if (right < 0) return null;
  const w = right - left + 1,
    h = bottom - top + 1;
  return { x: left, y: top, w, h, share: (w * h) / (width * height) };
}

// The small buffer as text, so it can cross a process boundary unchanged.
function encodeFrame(width, height, bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return width + "x" + height + "|" + text;
}
function decodeFrame(value) {
  const match = /^(\d+)x(\d+)\|([\s\S]*)$/.exec(String(value || ""));
  if (!match) return null;
  const bytes = new Uint8Array(match[3].length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = match[3].charCodeAt(i);
  return { width: Number(match[1]), height: Number(match[2]), bytes };
}

if (typeof module !== "undefined")
  module.exports = {
    hashBytes,
    hashPixels,
    caretOnly,
    changedRect,
    encodeFrame,
    decodeFrame,
  };
