const { validRegion } = require("../zoom");
const { detailRect } = require("../screen-sample");
const changed = "Paused · The target changed. Ask again.";

// What the model reads must be sharp enough for small text: a 1920-wide screen
// is sent at its own size, and only a larger one is scaled. Quality 82 rather
// than 78 because 12-point text is the first thing JPEG artefacts eat.
function jpeg(img, quality = 82, widest = 1920) {
  const { width, height } = img.getSize();
  const cap = widest > 0 ? widest : 1920;
  if (Math.max(width, height) > cap)
    img = img.resize(width >= height ? { width: cap } : { height: cap });
  return "data:image/jpeg;base64," + img.toJPEG(quality).toString("base64");
}

// A backed-up uplink cannot carry full-size pictures in time. Send a smaller,
// rougher one until it catches up, then go back to the configured size.
function frameSize(small, configured = 1920) {
  const widest = configured > 0 ? configured : 1920;
  return small
    ? { quality: 62, widest: Math.min(widest, 1280) }
    : { quality: 82, widest };
}

function compositorDetail(img, box) {
  const { width, height } = img.getSize();
  const { rect, region } = detailRect(width, height, box);
  return { frame: jpeg(img), image: jpeg(img.crop(rect), 92), region };
}

function displayKey({ id, scaleFactor, rotation, bounds }) {
  const { x, y, width, height } = bounds;
  return [id, scaleFactor, rotation, x, y, width, height].join("/");
}

// `display` is the one in the picture. It can be another one by now.
function bindScreen(
  frame,
  {
    guard,
    act,
    shared,
    display = shared(),
    reviewing,
    reviewCount,
    media,
    patchMatches,
  },
) {
  const key = displayKey(display);
  const reviews = reviewCount();
  const ensureDisplay = (current) => {
    current();
    if (displayKey(shared()) !== key) throw Error(changed);
  };
  const bound = guard.bind(frame, (steps, current) => {
    const check = () => ensureDisplay(current);
    check();
    return act(steps, false, check);
  });
  // Both closures consume the same one-use observation. Never grant a late
  // zoom request access to a newer screen, even one with identical pixels.
  const read = guard.bind(frame, async (_, current, box) => {
    const check = () => {
      ensureDisplay(current);
      if (reviewing() || reviewCount() !== reviews) throw Error(changed);
    };
    check();
    if (!validRegion(box)) throw Error("Invalid region");
    const hands = guard.hands();
    const shot = await media("zoom", box);
    check();
    if (!shot?.image) throw Error(changed);
    // Something else is there now. The AI decides from the whole screen again.
    if (!patchMatches(frame, shot.frame, { action: "wait" }, box))
      throw Object.assign(Error(changed), { outdated: true });
    guard.saw(shot.frame, hands);
    const { width, height } = display.bounds;
    return { ...shot, bounds: { width, height } };
  });
  bound.zoom = (box) => read([], box);
  return bound;
}
module.exports = { bindScreen, jpeg, frameSize, compositorDetail };
