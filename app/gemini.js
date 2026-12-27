const WebSocket = require("ws");
const { isDeepStrictEqual } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const { validate, local, modelTool, modelSteps } = require("./commands");
const { matchLabel, readWords } = require("./pointing");
const { isLoud } = require("./speech");
const { google, router } = require("./gemini-wire");
const { tool: blenderTool } = require("./blender");
const { record, summary, wall } = require("./step-summary");
const { liveModels } = require("./providers");
const { caretOnly, changedRect, decodeFrame } = require("./screen-hash");
const { googleLocationError } = require("./trouble");

const jpeg = "data:image/jpeg;base64,";

// What this request has already done, in the model's own language, built from
// the steps the app actually ran. A model that cannot see its own last steps
// loops; this is one short line, not a summary of itself.
const briefly = (step) => {
  const text = typeof step.text === "string" ? step.text.trim() : "";
  switch (step.action) {
    case "open":
      return `opened ${text || "an app"}`;
    case "click":
    case "click_control":
      return text ? `clicked "${text.slice(0, 40)}"` : "clicked";
    case "double_click":
      return text ? `double-clicked "${text.slice(0, 40)}"` : "double-clicked";
    case "right_click":
      return text ? `right-clicked "${text.slice(0, 40)}"` : "right-clicked";
    case "type":
      return `typed "${text.slice(0, 40)}"`;
    case "press":
      return `pressed ${text || "a key"}`;
    case "scroll":
      return step.dy > 0 ? "scrolled down" : "scrolled up";
    default:
      return "";
  }
};
function history(done) {
  if (!done?.length) return "";
  const lines = done.slice(-10).map(briefly).filter(Boolean);
  if (!lines.length) return "";
  return (
    `Already done in this request, oldest first: ${lines.join("; ")}. ` +
    "Do not repeat a step that already ran."
  );
}
// The live view is a stream, not a still: fast while something moves, slow
// when nothing does, and never faster than the machine can capture.
// Google's Live API takes discrete frames at 1 FPS and recommends 768x768
// for best results (docs.cloud.google.com/gemini/platform/models/live-api/
// send-audio-video-streams, read 27 Dec 2026). Four frames a second of a
// 1920-wide screen is six times the pixels at four times the rate, and it
// competes with the audio on the same uplink.
const streamSlowest = 2000;
const streamFastest = 1000;
const streamStart = 1000;
// The long edge sent to a live session. 768 is what the docs recommend; we
// send 1024 because the model still has to see small icons on a 1920 screen,
// and the name check reads the control tree rather than the picture.
const liveEdge = 1024;
// The model acts on the last picture it was sent. An old picture, or one
// still queued behind a slow uplink, is not this screen: a click read off it
// lands wherever the target used to be.
const staleBound = 2500;
const backlog = 512 * 1024;
const stallLimit = 20000;
// Errors that mean the user or the session is done, not that this route
// failed. Everything else is a wall the model can try to get round.
function recoverable(error) {
  const message = String(error?.message || "");
  return !/^(Paused ·|Cancelled|Turn on Voice first\.)/.test(message);
}
// Google can split a word as easily as it splits two words. Only restore
// a space at a transcript boundary if the visible text for this same turn
// agrees character for character. Never use it to interpret a command.
const spacingLimit = 16384;
function finalReply({ reply, written, splits }) {
  if (!written || !splits?.size || written.length <= reply.length) return reply;
  let at = 0;
  for (let i = 0; i < written.length; i++) {
    if (written[i] === reply[at]) at++;
    else if (written[i] !== " " || written[i - 1] === " " || !splits.has(at))
      return reply;
  }
  return at === reply.length ? written : reply;
}

// Before the socket opens, a transport error says nothing about the API key.
// Match only known codes. The error text can contain a credential or URL.
function openingFailure(code) {
  switch (code) {
    case "ECONNREFUSED":
      return "The Gemini Live connection was refused. Check your network or proxy settings.";
    case "ENETUNREACH":
    case "EHOSTUNREACH":
    case "ENETDOWN":
      return "Could not reach Gemini Live. Check your network or proxy settings.";
    case "CERT_NOT_YET_VALID":
    case "CERT_HAS_EXPIRED":
    case "CERT_REVOKED":
    case "CERT_UNTRUSTED":
    case "CERT_REJECTED":
    case "CERT_SIGNATURE_FAILURE":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_GET_ISSUER_CERT":
    case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return "Could not verify the Gemini Live server certificate. Check your device clock or contact your network administrator.";
    default:
      return "Gemini Live connection failed. Try again.";
  }
}

// One capture at a time. Skip unchanged background frames.
// A tool result must never be paired with a frame taken before the action.
// A change confined to this much of the screen can travel as a picture of that
// part alone, on a connection that bills for pictures.
const cropShare = 0.3;
// The note that keeps the model's coordinates meaning the whole screen.
function regionNote({ x, y, w, h }) {
  return `This picture is only part of the screen: the region from ${x},${y} to ${x + w},${y + h} on the 0 to 1000 grid of the whole screen. Coordinates still refer to the whole screen. Nothing else changed.`;
}

class ScreenStream {
  constructor(frame, send, error, displayVersion = () => 0) {
    this.frame = frame;
    this.displayVersion = displayVersion;
    this.send = send;
    this.error = error;
    this.lastSent = -Infinity;
    // How long to wait before the next frame. It follows the screen: a menu
    // opening or a page loading speeds it up, a still screen slows it down,
    // and a slow capture slows it down further so the machine is never
    // asked for more than it can give.
    this.interval = streamStart;
    this.controller = new AbortController();
  }
  close() {
    clearTimeout(this.timer);
    this.controller.abort();
    this.previous = null;
  }
  // The uplink is behind: ask for fewer pictures until it catches up.
  slow() {
    this.interval = streamSlowest;
  }
  async update(inline = false) {
    const { signal } = this.controller;
    while (this.reading) await this.reading;
    if (signal.aborted) return;
    clearTimeout(this.timer);
    this.reading = this.capture(signal, inline);
    try {
      return await this.reading;
    } finally {
      this.reading = null;
      if (!signal.aborted && this.continuous)
        this.timer = setTimeout(
          () => this.update().catch(this.error),
          this.interval,
        );
    }
  }
  // The part of the screen that changed, in 0-1000 of the whole screen, when
  // that part is small enough to be worth sending on its own.
  cropFor(sig) {
    const now = decodeFrame(sig),
      before = decodeFrame(this.signatureBefore);
    if (!now || !before) return null;
    const rect = changedRect(before.bytes, now.bytes, now.width, now.height);
    if (!rect || rect.share > cropShare) return null;
    const scale = 1000 / now.width;
    // A margin, so the model can see what the change belongs to.
    const pad = Math.max(2, Math.round(now.width * 0.04));
    const left = Math.max(0, Math.floor((rect.x - pad) * scale));
    const top = Math.max(0, Math.floor((rect.y - pad) * scale));
    const right = Math.min(1000, Math.ceil((rect.x + rect.w + pad) * scale));
    const bottom = Math.min(1000, Math.ceil((rect.y + rect.h + pad) * scale));
    return { x: left, y: top, w: right - left, h: bottom - top };
  }
  // The same screen, or one that only differs where a text cursor blinks.
  // Either way a picture would tell the model nothing new.
  sameScreen(sig) {
    if (sig === this.signatureBefore) return true;
    const now = decodeFrame(sig),
      before = decodeFrame(this.signatureBefore);
    if (!now || !before) return false;
    return caretOnly(before.bytes, now.bytes, now.width, now.height);
  }
  async capture(signal, inline) {
    // A cheap fingerprint first. Encoding a full picture only to learn that
    // nothing moved is the most expensive thing a still screen does, and on a
    // live session it happens once a second forever.
    // No await on a path with no fingerprint: a capture that has to start
    // synchronously still does.
    const sig =
      inline || !this.signature
        ? null
        : await this.signature().catch(() => null);
    if (signal.aborted) return;
    if (sig && this.sameScreen(sig) && this.version === this.displayVersion()) {
      this.interval = Math.min(streamSlowest, this.interval * 1.5);
      return;
    }
    // A billed connection pays for every picture, so a small change travels as
    // the part that changed, with a note saying where that part is.
    const box = this.billed ? this.cropFor(sig) : null;
    if (box && this.note) this.note(regionNote(box));
    let frame = await this.frame(this.continuous, false, liveEdge, box);
    // Matching pixels on two screens don't make them the same target.
    const unchanged = () =>
      this.previous === frame && this.version === this.displayVersion();
    // Gemini's ordered content and tool responses accept an inline image.
    // This keeps a new observation tied to the exact request that needs it.
    if (inline && !signal.aborted) {
      if (!frame?.startsWith(jpeg))
        throw Error("Missing Gemini Live screen frame.");
      this.previous = frame;
      this.version = this.displayVersion();
      this.sentAt = performance.now();
      this.signatureBefore = sig;
      return frame.slice(jpeg.length);
    }
    if (signal.aborted || !frame) return;
    if (unchanged()) {
      // Nothing moved: look again later, not at the same rate. The fingerprint
      // is current, because this is the picture that was last sent.
      this.signatureBefore = sig;
      this.interval = Math.min(streamSlowest, this.interval * 1.5);
      return;
    }
    const wait = this.lastSent + this.interval - performance.now();
    if (wait > 0) {
      // A just-completed action may still have the same view. In that case
      // we already returned above, without holding up the tool response.
      await delay(Math.ceil(wait), null, { signal }).catch(() => {});
      if (signal.aborted) return;
      frame = await this.frame(this.continuous, false, liveEdge);
    }
    if (signal.aborted || !frame) return;
    if (unchanged()) {
      this.interval = Math.min(streamSlowest, this.interval * 1.5);
      return;
    }
    if (!frame.startsWith(jpeg))
      throw Error("Gemini Live needs a JPEG screen frame.");
    const started = performance.now();
    this.send(frame.slice(jpeg.length));
    this.lastSent = performance.now();
    this.sentAt = this.lastSent;
    // What went out, so a round trip can be read against the picture it used.
    this.sentBytes = frame.length - jpeg.length;
    // Something changed, so the next look comes sooner; a still screen is
    // checked less often. Then the capture itself has the last word: if one
    // frame took longer than the interval, ask for the next one later.
    this.interval = Math.max(
      streamFastest,
      Math.min(streamSlowest, this.interval * 0.6),
    );
    this.interval = Math.max(this.interval, (this.lastSent - started) * 2);
    this.previous = frame;
    this.version = this.displayVersion();
    this.signatureBefore = sig;
  }
}

class Gemini {
  constructor(key, callbacks, Socket = WebSocket) {
    Object.assign(this, callbacks);
    this.Socket = Socket;
    this.direct = this.provider === "gemini";
    if (!liveModels[this.provider]?.includes(this.model))
      throw Error("Choose a Gemini Live model in Settings.");
    if (
      !key ||
      (!this.direct && !key.startsWith("sk-or-")) ||
      (this.direct && key.startsWith("sk-"))
    )
      throw Error(
        this.direct
          ? "Add a Google Gemini API key in Settings."
          : "Add an OpenRouter API key in Settings.",
      );
    // Blender is the one app that cannot be aimed at, so it gets its own tool.
    // It is only offered when the app can actually drive it.
    this.wire = (this.direct ? google : router)(
      key,
      this.model,
      this.preferences,
      this.blender ? [modelTool(this), blenderTool] : modelTool(this),
    );
    this.rate = this.wire.rate;
    this.seen = new Set();
  }
  async voiceReady() {
    await this.connect();
  }
  connect() {
    if (this.closed) return Promise.resolve();
    return (this.connection ??= this.open());
  }
  open(retry = true) {
    return new Promise((resolve, reject) => {
      const { url, headers } = this.wire;
      const ws = (this.ws = new this.Socket(url, {
        headers,
        perMessageDeflate: false,
        handshakeTimeout: 10000,
      }));
      const current = () => !this.closed && ws === this.ws;
      const fail = (message) => {
        if (!current()) return;
        if (this.ready) this.fail(message);
        else {
          reject(Error(message));
          this.disconnect();
        }
      };
      const setup = () => this.send(this.wire.setup(this.handle));
      this.finishConnect = resolve;
      this.timeout = setTimeout(
        () => fail("Gemini Live connection timed out."),
        15000,
      );
      const retryHandshake = () => {
        // No session was established, so no input or action is replayed.
        this.finishConnect = null;
        this.disconnect({ keepDeadline: true });
        const retrying = delay(400).then(() =>
          this.closed || this.connection !== retrying
            ? undefined
            : this.open(false),
        );
        this.connection = retrying;
        resolve(retrying);
      };
      let opened = false;
      ws.on("open", () => {
        opened = true;
        if (current() && this.direct) setup();
      });
      ws.on("error", (error) => {
        if (!current()) return;
        // The socket URL may contain a key. Never display the raw error.
        // ws emits a code-less handshake timeout before the setup timer fires.
        if (
          !opened &&
          (error?.code === "ETIMEDOUT" ||
            error?.message === "Opening handshake has timed out")
        )
          return fail("Gemini Live connection timed out.");
        switch (error?.code) {
          case "ECONNRESET":
            if (retry && !opened) return retryHandshake();
            return fail(
              "Gemini Live connection was reset. Check your network and try again.",
            );
          case "ENOTFOUND":
          case "EAI_AGAIN":
            return fail(
              "Could not resolve the Gemini Live server. Check your network and DNS.",
            );
          default:
            if (!opened) {
              const message = openingFailure(error?.code);
              return fail(this.tr?.(message) ?? message);
            }
            fail(
              "Gemini Live connection failed. Check your network and API key.",
            );
        }
      });
      ws.on("unexpected-response", (_, res) => {
        res.resume();
        if (!current()) return;
        if (retry && res.statusCode === 503) return retryHandshake();
        // A free key hits its per-minute limit mid-task. One pause and one
        // retry keeps a long task alive instead of ending it on the wall.
        if (retry && res.statusCode === 429 && !this.waited) {
          this.waited = true;
          return delay(2500).then(() => current() && retryHandshake());
        }
        fail(
          {
            401: "Check your Gemini Live provider key.",
            402: "OpenRouter needs more credits.",
            403: "Check your API key and access to this Live model.",
            429: "Gemini Live rate limit reached. Try again shortly.",
            503: "Gemini Live is temporarily unavailable. Try again shortly.",
          }[res.statusCode] ||
            "Gemini Live refused the connection (" + res.statusCode + ").",
        );
      });
      ws.on("close", (code, reason) => {
        if (!current()) return;
        if (this.direct && code === 1007) {
          const message = googleLocationError(reason?.toString());
          if (message) return fail(this.tr?.(message) ?? message);
        }
        fail(
          code === 1008 || code === 1007
            ? "Check your API key and access to " + this.model + "."
            : "Gemini Live disconnected. Start again to reconnect.",
        );
      });
      ws.on("message", (data) => {
        if (!current()) return;
        let event;
        try {
          event = this.wire.read(JSON.parse(data));
        } catch {
          return fail("Invalid Gemini Live message.");
        }
        if (event.error)
          return fail(
            "Gemini Live request failed. Check model access and quota.",
          );
        if (event.setup) return setup();
        if (event.ready && !this.ready) {
          clearTimeout(this.timeout);
          this.ready = true;
          this.finishConnect = null;
          this.screen = new ScreenStream(
            // Whether somebody asked for something, or it's only listening.
            (background, working, edge, box) =>
              this.frame(background, !!this.turn, liveEdge, box),
            (data) => this.send(this.wire.image(data)),
            (e) => fail(e.message),
            this.displayVersion,
          );
          // A connection that bills for pictures gets the changed part, with
          // a note saying where it is. Gemini streams frames and pays nothing
          // per picture, so it keeps whole ones.
          this.screen.billed = !this.direct;
          this.screen.note = (text) => {
            const messages = this.wire.note?.(text);
            if (messages) for (const message of messages) this.send(message);
          };
          if (this.streaming) this.startVideo();
          resolve();
          return;
        }
        if (this.ready) this.receive(event).catch((e) => fail(e.message));
      });
    });
  }
  send(message) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(message));
  }
  startVideo() {
    const screen = this.screen;
    screen.continuous = true;
    screen.update().catch((e) => {
      if (screen === this.screen) this.fail(e.message);
    });
  }
  audio(bytes) {
    if (this.closed || !this.ready) return;
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    if (!this.streaming) {
      this.streaming = true;
      this.startVideo();
    }
    // Bound the backlog on a slow uplink. Acting on seconds-old input is
    // unsafe, so drop what cannot go out in time, slow the pictures down and
    // ask for smaller ones until the uplink catches up. Only a stall that
    // outlasts the bound ends the session, because silence would look like a
    // dead app.
    if (this.ws.bufferedAmount > backlog) {
      this.screen?.slow();
      if (!this.congestedOn) {
        this.congestedOn = true;
        this.congested?.(true);
      }
      this.stalledAt ??= performance.now();
      if (performance.now() - this.stalledAt > stallLimit) {
        this.stalledAt = null;
        return this.fail("Gemini Live upload stalled. Check your connection.");
      }
      return;
    }
    if (this.congestedOn) {
      this.congestedOn = false;
      this.congested?.(false);
    }
    this.stalledAt = null;
    this.send(this.wire.audio(data.toString("base64")));
    // OpenRouter can deliver speech_stopped without a speech_started event.
    // Cancel a running batch locally while the provider detects the new turn.
    if (!this.direct && this.turn) {
      this.loud = isLoud(data) ? this.loud + 1 : 0;
      if (this.loud >= 4) this.barge();
    }
  }
  begin() {
    this.turn?.controller.abort();
    const turn = (this.turn = {
      rounds: 0,
      reply: "",
      controller: new AbortController(),
      startedAt: performance.now(),
    });
    this.loud = 0;
    this.arm();
    this.prepare?.();
    this.status("Thinking…");
    this.deadline(turn);
    return turn;
  }
  // Count only pauses after delivered characters. Reserving time for the
  // whole string would also extend approval waits and stalled actions.
  typingPause(ms) {
    if (this.turn?.pending) this.turn.pacing += ms;
  }
  deadline(turn) {
    clearTimeout(this.timer);
    turn.pacing = 0;
    const expire = () => {
      if (this.turn !== turn) return;
      if (turn.pacing) {
        this.timer = setTimeout(expire, turn.pacing);
        turn.pacing = 0;
        return;
      }
      this.fail("Gemini Live timed out. Start again to retry.");
    };
    this.timer = setTimeout(expire, 30000);
  }
  async ask(text) {
    if (this.closed) return;
    const turn = this.begin();
    turn.preparing = true;
    await this.connect();
    if (this.turn !== turn) return;
    const data = await this.screen.update(this.direct);
    if (this.turn !== turn) return;
    if (!this.screen.previous?.startsWith(jpeg))
      throw Error("Gemini Live needs a JPEG screen frame.");
    this.expect(turn, text);
    const frame = this.screen.previous;
    const hint = this.observe && (await this.observe(frame));
    if (this.turn !== turn) return;
    turn.invoke = this.bind?.(frame);
    turn.observed = true;
    turn.preparing = false;
    for (const message of this.wire.text(
      hint ? hint + "\n" + text : text,
      data,
    ))
      this.send(message);
  }
  // Only constrain the next tool call. A transcript never triggers input by itself.
  expect(turn, raw) {
    if (turn.rounds || typeof raw !== "string") return;
    const text = raw
      .trim()
      .replace(/[.!?]+$/, "")
      .trim();
    const step = local(text, this.language);
    const newTab = step?.action === "press" && step.text === "primary+t";
    turn.builtin =
      step?.action === "scroll" || newTab || /^press space$/i.test(text)
        ? step
        : null;
    turn.target = /^(?:point (?:at|to)|highlight) (?:the )?(.{1,120})$/i.exec(
      text,
    )?.[1];
    const frame = turn.requestFrame ?? this.screen?.previous;
    if (turn.target && frame) {
      turn.reading = this.findLabel(
        frame,
        turn.target,
        turn.controller.signal,
        turn,
      );
    }
  }
  // Transcript fragments refine the target on one frame. Read its words once
  // per turn, so the cache ends with the turn.
  findLabel(frame, text, signal, turn = {}) {
    if (turn.ocr?.frame !== frame)
      turn.ocr = { frame, words: this.readWords(frame, signal) };
    return turn.ocr.words.then(
      (r) => r && matchLabel(r.words, text, r.width, r.height),
    );
  }
  readWords(frame, signal) {
    return readWords(frame, signal);
  }
  async receive(e) {
    if (e.resume) this.handle = e.resume.resumable ? e.resume.newHandle : null;
    if (e.renew) {
      this.renew = true;
      return this.renewIfIdle();
    }
    if (e.cost != null) this.cost?.(e.cost);
    if (e.started) this.speaking = true;
    if (
      e.started ||
      e.interrupted ||
      e.cancelled?.some((id) => this.turn?.pending?.has(id))
    ) {
      this.barge();
      return;
    }
    if (e.spoken && this.streaming) {
      this.speaking = false;
      if (!this.turn) {
        // Video keeps arriving during recognition and planning. A newer
        // layout cannot confirm the target of the first spoken action.
        const turn = this.begin();
        turn.requestFrame = this.screen?.previous;
        turn.requestVersion = this.screen?.version;
      }
    }
    const turn = this.turn;
    // Never let a frame, a greeting or a late response initiate desktop input.
    if (!turn || turn.preparing) return;
    if (e.transcript && this.streaming) {
      // Google streams input transcription in fragments; OpenRouter sends it whole.
      turn.heard = this.direct
        ? (turn.heard || "") + e.transcript
        : e.transcript;
      this.expect(turn, turn.heard);
    }
    if (e.visible && turn.written !== null) {
      const text = (turn.written ?? "") + e.visible;
      turn.written = text.length <= spacingLimit ? text : null;
    }
    if (e.delta) {
      if (this.direct && turn.reply && turn.reply.length < spacingLimit)
        (turn.splits ??= new Set()).add(turn.reply.length);
      turn.reply += e.delta;
      this.status(turn.reply);
      // Audio playback can outlast the transcript by more than a second.
      if (!turn.previewed && !turn.rounds && turn.reply.trim()) {
        turn.previewed = true;
        this.preview?.(turn.reply);
      }
      this.deadline(turn);
    }
    if (e.calls?.length) {
      // How long he waited for this action, measured on his machine, with the
      // picture the model was looking at. This is the only honest way to know
      // whether a smaller frame is faster for him.
      this.timed?.({
        ms: Math.round(performance.now() - turn.startedAt),
        bytes: this.screen?.sentBytes ?? 0,
        width: this.frameWidth ?? 0,
        actions: e.calls.length,
      });
      return this.execute(turn, e.calls);
    }
    if (e.done) {
      // Native NON_BLOCKING tools close the originating model turn before
      // generating a follow-up. The router folds the calls into response.done.
      if (turn.toolTurn) {
        turn.toolTurn = false;
        return;
      }
      if (turn.pending) return;
      turn.controller.abort();
      this.turn = null;
      clearTimeout(this.timer);
      // The block is the answer when something ran: it comes from the steps,
      // so it cannot be skipped or dressed up. The model's own closing line
      // stands down instead of saying the same thing twice, and only survives
      // when it asks something the block cannot answer.
      const ran = summary(turn.log);
      const reply = finalReply(turn).trim();
      const asking = /[?؟]\s*$/.test(reply);
      this.done(
        (ran
          ? [ran, asking ? reply : ""].filter(Boolean).join("\n\n")
          : reply) || "Done",
      );
      this.renewIfIdle();
    }
  }
  // Is the picture the model was given still this screen? A frame that never
  // went out, an old one, or one stuck behind a slow uplink all answer no.
  fresh() {
    if (!this.screen?.previous || !this.screen.sentAt) return false;
    if ((this.ws?.bufferedAmount ?? 0) > backlog) return false;
    return performance.now() - this.screen.sentAt <= staleBound;
  }
  renewIfIdle() {
    if (!this.renew || this.turn || this.speaking || this.closed) return;
    this.renew = false;
    this.disconnect();
    this.connect().catch((err) => this.fail(err.message));
  }
  async execute(turn, calls) {
    if (calls.every((c) => this.seen.has(c.id))) return;
    const single = !!(turn.builtin || turn.target);
    if (single && turn.pending) return;
    // Counting steps is not a safety measure. Twenty rounds ended jobs that
    // were going fine; the repeated action and the run of failures below are
    // what actually stops a loop.
    if (turn.pending || turn.rounds + calls.length > 40)
      throw Error("Paused. Ask to continue.");
    const ids = new Set();
    let batches;
    try {
      batches = calls.map((c) => {
        if (
          typeof c.id !== "string" ||
          !c.id ||
          ids.has(c.id) ||
          this.seen.has(c.id)
        )
          throw Error("Invalid Gemini Live tool call.");
        ids.add(c.id);
        // A Blender operation runs on its own: it changes the scene, and its
        // answer comes from Blender rather than from the next picture.
        if (c.name === "blender") {
          if (!this.blender || single || calls.length !== 1)
            throw Error("Unsupported action");
          return { blender: c.args };
        }
        if (c.name !== "desktop") throw Error("Invalid Gemini Live tool call.");
        return modelSteps(c.args?.steps, this, single ? null : turn.invoke);
      });
    } catch (error) {
      // Anything the app can read but will not do (an action it does not
      // have, a reference it cannot use) is not a dead end. Malformed calls
      // still fail, because guessing what they meant is how a wrong action
      // runs.
      if (!/^Unsupported/.test(String(error?.message))) throw error;
      // A call the app cannot run is not a dead end. Say what it can do,
      // send the screen back, and let the model take the nearest supported
      // route instead of stopping the person with a generic error.
      const can = modelTool({}).parameters.properties.steps.items.properties
        .action.enum;
      const output = `Nothing ran: ${error?.message || "that call could not be read"}. This app can only do these actions: ${can.join(", ")}. Do the same thing with one of them, on this screen.`;
      const data = await this.screen.update(this.direct).catch(() => null);
      if (this.say)
        this.say(
          "That action isn’t one I can do. Trying the nearest one instead.",
        );
      const results = calls.map((c) => ({
        id: c.id,
        name: c.name || "desktop",
        response: { output },
      }));
      if (this.turn !== turn) return;
      for (const message of this.wire.results(results, data))
        this.send(message);
      return;
    }
    if (this.bind && !single && batches.length > 1)
      throw Error("Paused · Waiting for a new screen.");
    if (!this.screen.previous)
      throw Error("Waiting for a screen image. Retry your request.");
    if (
      turn.requestFrame &&
      turn.requestVersion !== this.screen.displayVersion()
    )
      throw Error("Paused · The target changed. Ask again.");
    if (single) {
      const first = batches[0][0];
      if (turn.builtin) {
        if (first.action !== turn.builtin.action)
          throw Error("Action did not match the spoken command.");
        // Correct the command without dropping a reason to ask for review.
        const step = { ...turn.builtin };
        if (first.effect !== "none") step.effect = first.effect;
        batches[0] = validate([step]);
      } else if (!["label", "box"].includes(first.action)) {
        throw Error("A pointing request can only draw a marker.");
      } else batches[0] = [first];
    }
    // Live providers can retry an action with a new call ID before the
    // updated screen arrives. Don't apply an identical input twice.
    const comparison = batches.map(
      (steps) => turn.invoke?.forComparison?.(steps) ?? steps,
    );
    const repeat =
      batches.flat().some((s) => s.action !== "wait") &&
      isDeepStrictEqual(turn.previous, comparison);
    if (repeat && turn.skipped) {
      this.turn = null;
      clearTimeout(this.timer);
      this.done("Paused a repeated action. Ask to continue.");
      this.renewIfIdle();
      return;
    }
    turn.previous = comparison;
    turn.skipped = repeat;
    turn.pending = ids;
    turn.walls ??= 0;
    turn.toolTurn = this.direct;
    turn.rounds += calls.length;
    for (const id of ids) this.seen.add(id);
    const results = [];
    try {
      // Live audio has no initial text turn. Keep the first lookup local.
      if (!turn.observed && this.observe) {
        const frame = turn.requestFrame ?? this.screen.previous;
        turn.requestFrame = null;
        await this.observe(frame, false);
        if (this.turn !== turn) return;
        turn.invoke = this.bind?.(frame);
        turn.observed = true;
      }
      // The picture the model answered belongs to an earlier screen when the
      // uplink is behind or the last frame is old. Press nothing, send a
      // fresh picture and let it ask again: acting on that picture is how a
      // click lands on the wrong thing.
      const stale = !this.fresh();
      if (stale) {
        this.screen.update().catch(() => {});
        if (this.say)
          this.say("Paused · The screen isn’t clear yet. One moment.");
      }
      for (const [i, steps] of batches.entries()) {
        const skip = repeat || stale || (i > 0 && single);
        let input = steps;
        if (!skip && turn.target && turn.reading) {
          const point = await turn.reading;
          if (this.turn !== turn) return;
          if (point)
            input = validate([
              { action: "label", text: turn.target, ...point },
            ]);
        }
        let output;
        if (skip)
          output = stale
            ? "Nothing ran: the picture of the screen was out of date or still uploading. A fresh picture follows. Wait for it, then ask again."
            : "This action already ran. The duplicate was skipped. Stop and wait for a new request.";
        else {
          try {
            output = steps?.blender
              ? JSON.stringify(await this.blender(steps.blender))
              : await (this.bind ? turn.invoke(input) : this.act(input));
          } catch (error) {
            if (this.turn !== turn) return;
            // A step that failed is information, not the end of the turn.
            // Hand the reason back so the next call can take another route.
            if (!recoverable(error)) throw error;
            // Already stalled: something ran before this wall, so it is
            // worth a word. One sentence, once, not on every attempt.
            if (turn.rounds > 1 && this.say) this.say(wall(input, error));
            record((turn.log ??= []), input, "failed");
            // Twice in a row is a wall. A single miss is information.
            if (++turn.walls >= 2)
              throw Error(
                "Paused · Two steps in a row did not work. Ask again.",
              );
            output = `Failed and nothing was done: ${error?.message || "unknown error"}. Do not repeat it. Say in one short sentence, in the user's language, what failed and what you will try instead, then make the next call by another route.`;
          }
          if (this.turn !== turn) return;
        }
        if (turn.invoke?.unsent?.()) {
          // Nothing ran, so it isn't done, and the same call isn't a repeat.
          if (single) throw Error("Paused · The target changed. Ask again.");
          turn.previous = null;
        }
        record((turn.log ??= []), input, "done");
        // The run of failures breaks as soon as something works.
        turn.walls = 0;
        for (const step of Array.isArray(input) ? input : [input]) {
          (turn.done ??= []).push(step);
          if (step?.expect) (turn.expects ??= []).push(step.expect);
        }
        results.push({
          id: calls[i].id,
          // The answer must carry the name it was called by, or the model sees
          // a desktop result for a Blender call.
          name: calls[i].name || "desktop",
          response: { output: output || "Executed" },
        });
      }
      // The app already knows when an exact one-step request is complete.
      // Acknowledge it without asking the model to act or narrate again.
      if (single) {
        for (const message of this.wire.results(results, null, true))
          this.send(message);
        this.turn = null;
        turn.controller.abort();
        clearTimeout(this.timer);
        this.done(turn.target ? "Marked · " + turn.target : "Done");
        this.renewIfIdle();
        return;
      }
      this.arm();
      const data = await this.screen.update(this.direct);
      if (this.turn !== turn) return;
      const frame = this.screen.previous;
      const hint =
        this.observe && (await this.observe(frame, true, turn.expects));
      turn.expects = null;
      if (this.turn !== turn) return;
      turn.invoke = this.bind?.(frame);
      if (hint) results.at(-1).response.output += "\n" + hint;
      const done = history(turn.done);
      if (done) results.at(-1).response.output += "\n" + done;
      turn.pending = null;
      this.deadline(turn);
      for (const message of this.wire.results(results, data))
        this.send(message);
    } catch (e) {
      if (this.turn === turn) throw e;
    }
  }
  barge() {
    if (!this.turn) return;
    this.turn.controller.abort();
    this.turn = null;
    clearTimeout(this.timer);
    this.cancel();
    this.done("Listening…");
  }
  interrupt() {
    this.turn?.controller.abort();
    this.cancel();
    if (this.turn || this.speaking) {
      this.turn = null;
      this.speaking = false;
      this.handle = null;
      this.disconnect();
      if (this.streaming) this.connect().catch((e) => this.fail(e.message));
    }
  }
  disconnect({ keepDeadline = false } = {}) {
    clearTimeout(this.timeout);
    if (!keepDeadline) clearTimeout(this.timer);
    this.screen?.close();
    this.screen = null;
    this.ready = false;
    this.connection = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.finishConnect?.();
    this.finishConnect = null;
  }
  close() {
    this.turn?.controller.abort();
    this.closed = true;
    this.turn = null;
    this.disconnect();
    this.handle = null;
  }
  fail(message) {
    if (this.closed) return;
    this.close();
    this.error(message);
  }
}
module.exports = { Gemini, ScreenStream };
