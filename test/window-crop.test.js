const test = require("node:test");
const assert = require("node:assert/strict");
const { translate, matchesCrop } = require("../app/zoom");

// A 1920x1080 laptop with a 900x600 app window at (400, 200): the shape of the
// case a crop is for, a window that is much smaller than the screen.
const bounds = { width: 1920, height: 1080 };
const window = { x: 400, y: 200, width: 900, height: 600 };
const region = {
  x: (window.x * 1000) / bounds.width,
  y: (window.y * 1000) / bounds.height,
  w: (window.width * 1000) / bounds.width,
  h: (window.height * 1000) / bounds.height,
};
const screenPoint = (step) => ({
  x: Math.round((step.x * bounds.width) / 1000),
  y: Math.round((step.y * bounds.height) / 1000),
});

test("a click in the middle of a cropped window lands in the middle of that window", () => {
  const click = { action: "click", effect: "none", x: 500, y: 500 };
  const mapped = translate(click, region, bounds);
  assert.deepEqual(screenPoint(mapped), {
    x: window.x + window.width / 2,
    y: window.y + window.height / 2,
  });
  // The picture the model saw is the window, so its top left is the window's.
  const corner = translate({ ...click, x: 0, y: 0 }, region, bounds);
  assert.deepEqual(screenPoint(corner), { x: window.x, y: window.y });
});

test("a click at the edge of the crop stays inside the window, never beside it", () => {
  const click = { action: "click", effect: "none" };
  for (const [x, y] of [
    [999, 999],
    [0, 999],
    [999, 0],
    [500, 999],
  ]) {
    const mapped = translate({ ...click, x, y }, region, bounds);
    const at = screenPoint(mapped);
    assert.ok(at.x >= window.x && at.x < window.x + window.width, `x ${at.x}`);
    assert.ok(at.y >= window.y && at.y < window.y + window.height, `y ${at.y}`);
  }
});

test("the region the app records is the region the crop actually covers", () => {
  // The recorded region and the crop it was taken from are the same rectangle,
  // and one that moved by 40 pixels is not.
  const box = { x: region.x, y: region.y, w: region.w, h: region.h };
  assert.equal(matchesCrop(box, region, bounds), true);
  assert.equal(
    matchesCrop(
      { ...box, x: box.x + (40 * 1000) / bounds.width },
      region,
      bounds,
    ),
    false,
  );
  assert.equal(
    matchesCrop(
      { ...box, w: box.w + (200 * 1000) / bounds.width },
      region,
      bounds,
    ),
    false,
  );
});

test("a click outside the picture is refused rather than mapped somewhere else", () => {
  const click = { action: "click", effect: "none", x: 1000, y: 1000 };
  assert.throws(() => translate(click, region, bounds), /Invalid position/);
});
