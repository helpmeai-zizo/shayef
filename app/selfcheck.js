// Whether this computer actually does what Shayef asks of it. One window that
// the check opens itself, one line typed into it, read back from the window,
// and the window closed without saving anything. Nothing of his is opened,
// changed or saved, and the answer is a sentence he can read in half a minute
// instead of a claim from a build machine that refuses injected input.
const line = "شايف بيجرب الشاشة على الجهاز ده";

const plain = (text, values = {}) =>
  String(text).replace(/\{(\w+)\}/g, (all, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : all,
  );

// The line is in the window when a control in that window carries it: Notepad's
// text area reports what it holds as its own name.
function shows(items, text) {
  const wanted = String(text || "").trim();
  if (!wanted) return false;
  return (items || []).some((one) => String(one?.name || "").includes(wanted));
}

async function run({
  open,
  read,
  type,
  close,
  wait = () => Promise.resolve(),
  tries = 15,
  text = line,
} = {}) {
  const did = [];
  let opened = null;
  try {
    opened = await open();
    did.push("open");
    // A cold window takes a moment to appear. Looking again is cheap; guessing
    // that it is there is not.
    let items = [];
    for (let i = 0; i < tries && !items.length; i++) {
      if (i) await wait();
      items = (await read()) || [];
    }
    if (!items.length) return { ok: false, did, stopped: "no-window" };
    did.push("read");
    await type(text);
    did.push("type");
    let back = false;
    for (let i = 0; i < tries && !back; i++) {
      if (i) await wait();
      back = shows(await read(), text);
    }
    if (!back) return { ok: false, did, stopped: "not-typed" };
    did.push("read-back");
    return { ok: true, did, stopped: "" };
  } catch (error) {
    return { ok: false, did, stopped: "failed:" + (error?.message || error) };
  } finally {
    // His machine is left as it was found: the window the check opened is the
    // only thing that closes, and it is closed by the process that opened it,
    // so nothing is saved and no question is left on his screen.
    if (opened != null) {
      try {
        await close(opened);
        did.push("closed");
      } catch {}
    }
  }
}

// What he reads, in his own language. Every stop says what was left alone.
function sentence(result, say = plain) {
  if (result?.ok)
    return say(
      "The screen worked. I opened Notepad, typed a line, read it back, and closed it without saving anything.",
    );
  if (result?.stopped === "no-window")
    return say(
      "Notepad did not open, so nothing was tested. Nothing on your machine was changed.",
    );
  if (result?.stopped === "not-typed")
    return say(
      "I typed a line but could not read it back, so typing on this machine is not working yet. Nothing was saved.",
    );
  const why = String(result?.stopped || "").replace(/^failed:/, "");
  return say("The check stopped: {why}. Nothing was saved.", { why });
}

module.exports = { line, run, sentence, shows };
