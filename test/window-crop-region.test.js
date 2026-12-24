const test = require("node:test");
const assert = require("node:assert/strict");
const { cropRegion } = require("../app/controls/window-crop");

const bounds = { width: 1920, height: 1080 };
const frame = (x, y, w, h) => ({ x, y, w, h });

test("a window smaller than the screen is worth cropping to", () => {
  // 900x600 at (400, 200): a quarter of the screen.
  const region = cropRegion(frame(208.3, 185.2, 468.8, 555.6), bounds);
  assert.deepEqual(region, frame(208.3, 185.2, 468.8, 555.6));
});

test("a window that fills the screen is sent as it is", () => {
  assert.equal(cropRegion(frame(0, 0, 1000, 1000), bounds), null);
  // Maximised windows still leave a taskbar and borders.
  assert.equal(cropRegion(frame(0, 0, 1000, 960), bounds), null);
  // 55% of the area is the line.
  assert.equal(cropRegion(frame(0, 0, 1000, 560), bounds), null);
  assert.deepEqual(cropRegion(frame(0, 0, 1000, 500), bounds), {
    x: 0,
    y: 0,
    w: 1000,
    h: 500,
  });
});

test("a window half off the screen, or too small to see, is not cropped", () => {
  assert.equal(cropRegion(frame(-40, 100, 500, 500), bounds), null);
  assert.equal(cropRegion(frame(700, 100, 500, 500), bounds), null);
  // 60 by 60 pixels is a tooltip, not a window worth a picture of its own.
  assert.equal(cropRegion(frame(100, 100, 31, 55), bounds), null);
  assert.equal(cropRegion(null, bounds), null);
  assert.equal(cropRegion(frame(0, 0, 500, 500), null), null);
  assert.equal(cropRegion(frame(NaN, 0, 500, 500), bounds), null);
});
