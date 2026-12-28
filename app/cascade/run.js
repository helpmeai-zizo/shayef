// Where the cascade meets the app. Everything it needs to run a step is passed
// in, so the same code can be checked without Electron and without a desktop.
const { decide } = require("./decide");
const { hisWork, offScreen } = require("./rules");

// A request the app should answer without a model, or false so the caller
// carries on exactly as it did before.
async function request(input, options) {
  const {
    act,
    again,
    app = "",
    epoch = () => 0,
    finish,
    language = "auto",
    map,
    note = () => {},
    platform = process.platform,
    // What he told us about his own work, so «افتح فيديو النهاردة» opens the
    // folder he saved instead of asking a model to find it.
    profile,
    review = false,
    token = epoch(),
    tr = (text) => text,
  } = options;
  if (review) return false;
  const started = performance.now();

  // His own folder or program, named in his words, and keys, apps and
  // scrolling: none of these need the screen, and reading the window first
  // would cost more than the whole answer.
  const quick =
    hisWork(input, profile) || offScreen(input, { language, platform });
  if (quick) {
    note({ ...quick, roundTrips: 0, ms: performance.now() - started });
    return dispatch(quick, { act, again, epoch, finish, token, tr });
  }

  // Only a request that names something on screen reads it, and it is read
  // once, from the same tree the app already uses for a model.
  const items = await Promise.resolve(map({ named: true })).catch(() => null);
  if (token !== epoch()) return true;
  if (!items?.length) return false;

  const decided = await decide(input, {
    app,
    items,
    ask: options.ask,
    profile,
  });
  if (token !== epoch()) return true;
  note(decided);
  if (decided.handoff) return false;
  return dispatch(decided, { act, again, epoch, finish, token, tr });
}

async function dispatch(decided, { act, again, epoch, finish, token, tr }) {
  if (!decided?.steps?.length) {
    // The switch was already the way the person wanted it. Nothing is sent.
    if (!decided?.already) return false;
    if (token === epoch()) finish(tr("Done"));
    if (decided.rest) again?.(decided.rest);
    return true;
  }
  const result = await act(decided.steps, false);
  if (token !== epoch()) return true;
  finish(result || tr("Done"));
  // The rest of a compound request is a new request: the screen has changed,
  // so it is read again rather than guessed at from the old one.
  if (decided.rest) again?.(decided.rest);
  return true;
}

module.exports = { dispatch, request };
