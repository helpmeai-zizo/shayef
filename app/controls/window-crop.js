// Sending the whole desktop when the work is in one window spends the picture
// on things that are not the task: on a large screen a small dialog arrives
// as a few pixels of text. A crop of the window being driven is sharper, but
// only when the window is actually smaller than the screen, and only when the
// app can tell exactly which rectangle it sent.
const most = 0.55;
const least = 80;

// A frame is in thousandths of the screen, like a step. Null means send the
// whole screen, which is also what happens when the window fills it.
function cropRegion(frame, bounds) {
  if (!frame || !bounds) return null;
  const { x, y, w, h } = frame;
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
  const width = (w * bounds.width) / 1000;
  const height = (h * bounds.height) / 1000;
  if (width < least || height < least) return null;
  // Everything inside the screen, or nothing: a window half off the edge has
  // no rectangle the app can honestly claim to have sent.
  if (x < 0 || y < 0 || x + w > 1000 || y + h > 1000) return null;
  if ((width * height) / (bounds.width * bounds.height) > most) return null;
  return { x, y, w, h };
}
module.exports = { cropRegion };
