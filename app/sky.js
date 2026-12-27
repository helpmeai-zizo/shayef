// The surface behind setup. It is ours: the crimson the bar is made of, and
// the eye's own rings, which widen as setup moves forward. No landscape, no
// sky, nothing borrowed from anyone else's mark.
//
// One number decides it, as before: the height, 0 at the start and 1 at the
// end. The rings open and the surface deepens with it, and nothing here draws
// when the window is hidden or the person asked for less motion.
const fallback = {
  top: "#a80f26",
  bottom: "#7d0b17",
  brand: "#d8233a",
};
const read = (canvas, name, other) =>
  getComputedStyle(canvas).getPropertyValue(name).trim() || other;
const smooth = (from, to, x) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

class Sky {
  constructor(canvas) {
    this.canvas = canvas;
    this.height = this.target = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    this.last = 0;
    document.addEventListener("visibilitychange", () => this.run());
  }
  climb(to) {
    this.from = this.height;
    this.target = Math.max(0, Math.min(1, Number(to) || 0));
    this.began = performance.now();
    this.run();
  }
  run() {
    if (this.frame || document.hidden) return;
    const step = (time) => {
      this.frame = null;
      if (document.hidden) return;
      // Thirty frames a second is enough for rings that only widen.
      if (time - this.last > 30) {
        this.last = time;
        const still = this.still.matches;
        const t = still ? 1 : Math.min(1, (time - this.began) / 1400);
        const ease = 1 - (1 - t) ** 3;
        this.height = this.from + (this.target - this.from) * ease;
        this.draw(still);
        if (still || t >= 1) return;
      }
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  draw() {
    const { canvas, height: up } = this;
    const ratio = Math.min(2, devicePixelRatio) || 1;
    const width = Math.round(720 * ratio);
    const tall = Math.round(596 * ratio);
    if (canvas.width !== width || canvas.height !== tall) {
      canvas.width = width;
      canvas.height = tall;
    }
    const c = canvas.getContext("2d");
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, 720, 596);
    const top = read(canvas, "--color-surface-top", fallback.top);
    const bottom = read(canvas, "--color-surface-bottom", fallback.bottom);
    // The brand crimson is the token the bar's own crimson comes from.
    const brand = read(canvas, "--color-sky", fallback.brand);

    // The surface itself: one journey, from the mark's brightest crimson at
    // the top through its darker crimsons into the warm near-black. Every
    // stop is a token, so the canvas and the window's own background agree.
    const bright = read(canvas, "--color-surface-bright", top);
    const solid = read(canvas, "--color-surface-solid", top);
    const accent = read(canvas, "--color-accent", top);
    const deep = read(canvas, "--color-surface-deep", bottom);
    const ink = read(canvas, "--color-ink", bottom);
    const ground = c.createLinearGradient(0, 0, 0, 596);
    ground.addColorStop(0, bright);
    ground.addColorStop(0.12, accent);
    ground.addColorStop(0.26, solid);
    ground.addColorStop(0.44, bottom);
    ground.addColorStop(0.62, deep);
    ground.addColorStop(0.78, ink);
    ground.addColorStop(1, ink);
    c.fillStyle = ground;
    c.fillRect(0, 0, 720, 596);

    // The eye's rings, from the corner the mark sits in, opening as setup
    // moves on. They are the only drawing, and they are our own geometry.
    const cx = 596;
    const cy = 92;
    const rings = 7;
    for (let i = 0; i < rings; i++) {
      const grow = (i + 1) / rings;
      const radius = 54 + grow * (170 + up * 200);
      c.beginPath();
      c.arc(cx, cy, radius, 0, Math.PI * 2);
      c.strokeStyle = brand;
      c.globalAlpha = 0.22 * (1 - grow * 0.5) * (0.55 + up * 0.45);
      c.lineWidth = 1 + (1 - grow) * 1.4;
      c.stroke();
    }
    c.globalAlpha = 1;

    // A soft light where the rings come from, so the corner does not read as
    // flat paint, and a deepening at the foot where the cards sit.
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 520);
    glow.addColorStop(0, brand);
    glow.addColorStop(1, "transparent");
    c.globalAlpha = 0.16 + up * 0.06;
    c.fillStyle = glow;
    c.fillRect(0, 0, 720, 596);
    c.globalAlpha = 1;
    // The foot deepens into the ink rather than back into crimson: the bottom
    // of this window is the black end of the journey, not a dimmer red.
    const foot = c.createLinearGradient(0, 380, 0, 596);
    foot.addColorStop(0, "transparent");
    foot.addColorStop(1, ink);
    c.globalAlpha = 0.28 + smooth(0.4, 1, up) * 0.3;
    c.fillStyle = foot;
    c.fillRect(0, 380, 720, 216);
    c.globalAlpha = 1;
  }
}
