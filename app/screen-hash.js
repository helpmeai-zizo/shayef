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
if (typeof module !== "undefined") module.exports = { hashBytes, hashPixels };
