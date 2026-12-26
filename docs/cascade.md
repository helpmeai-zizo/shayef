# The decision cascade

Shayef decides a step in the order skyfall does, and for the same reason: a
model round trip costs seconds, and most requests do not need one. The cascade
is `app/cascade/`, and it sits in front of the model in `app/main.js` at the
point where a typed or spoken request would otherwise become a model call.

Today every step costs a screenshot and a model call from scratch. On the
machine this was built for that is 2-4 s per step, and it is where the seconds
go.

## The four tiers

1. **Rules, no model call.** The words of the request are matched against the
   app's own tables and against the window's controls: keys, apps, scrolling
   and quoted text from `app/shortcuts.js` and `app/commands.js`, then a named
   control from the UI Automation tree. A rule that names a control produces
   the click directly, and a switch is read before it is pressed, so a switch
   that is already the way the person wants it is not pressed at all.
2. **One question about the element.** When the words do not settle which
   control is meant, the cascade asks one short question with the control list
   as text - a name, a role and a place for each - and no image. This is
   `app/cascade/model.js`: a plain Chat Completions request through the
   connection the person already chose (OpenAI, OpenRouter, Vercel, DeepSeek,
   TrustedRouter or their own gateway), answered with one element id. It is one
   round trip, it carries no pixels, and every failure - a refusal, a timeout,
   a reply that is not JSON - falls through to the next tier.
3. **A picture, last.** Only a request the tree cannot answer at all reaches
   the picture, and then it goes to the model exactly as it does today. Nothing
   is slower than before, because this tier _is_ the old path.
4. **A check after the step.** A click on a menu item carries an expectation
   (`{control, appears: false}`) that the app verifies by itself, and every
   other step keeps the app's existing check for a screen that did not change.
   A step that did nothing is not reported as done.

## What it reuses

The hand was already there and stays: UI Automation through
`app/controls/windows.js`, the 0-1000 grid and control references in
`app/controls/map.js`, review and approval in `app/controls/guard.js`, and
`SendInput` through the C# helper. The cascade only decides _which_ step to
take. Review, takeover, cancellation and the target re-check are unchanged, so
a rule-resolved click is approved exactly like a model's click.

## How it differs from skyfall

- Skyfall's router is a model call because its model is on the device and a
  call is cheap. Here the model is hosted and the call is the cost, so the
  route is classified locally, from the request's own words.
- Skyfall grounds clicks on the accessibility tree with a model scoring element
  ids. The same interface is here (`ask`), but a lexical ranking over the tree
  answers first, because a label list is small and the words are known.
- The vision tier is not a new call. It is the app's existing model path, so a
  request that needs a picture is never worse than before.

## The numbers

Run `node scripts/cascade-bench.js` to reproduce them, `--json` for the same
numbers as data. Four everyday screens - a browser, File Explorer, Settings and
a dialog - and the requests people actually make on them. The model tier is a
stub that returns the element the task needs: the counts measure how often a
model is asked at all, not a model's accuracy.

| Task                                                        | Decided by |     Steps | Model calls | Deciding |
| ----------------------------------------------------------- | ---------- | --------: | ----------: | -------: |
| open a new tab                                              | rule       | 1 (was 1) |   0 (was 1) |  0.00 ms |
| click Book now                                              | screen     | 1 (was 1) |   0 (was 1) |  0.19 ms |
| type "cheap flights to cairo" in the Address and search bar | screen     | 2 (was 2) |   0 (was 2) |  0.21 ms |
| go back                                                     | rule       | 1 (was 1) |   0 (was 1) |  0.00 ms |
| click the picture of the truck                              | look       | 0 (was 1) |   1 (was 1) |  0.25 ms |
| click Sign in                                               | model-pick | 1 (was 1) |   1 (was 1) |  0.18 ms |
| click Documents                                             | screen     | 1 (was 1) |   0 (was 1) |  0.09 ms |
| click the New button                                        | screen     | 1 (was 1) |   0 (was 1) |  0.09 ms |
| turn on Bluetooth                                           | screen     | 1 (was 1) |   0 (was 1) |  0.09 ms |
| turn on Night light                                         | screen     | 0 (was 0) |   0 (was 1) |  0.11 ms |
| click Windows Update                                        | screen     | 1 (was 1) |   0 (was 1) |  0.12 ms |
| click Save                                                  | screen     | 1 (was 1) |   0 (was 1) |  0.04 ms |
| click Don't save                                            | screen     | 1 (was 1) |   0 (was 1) |  0.06 ms |
| open Notepad                                                | rule       | 1 (was 1) |   0 (was 1) |  0.00 ms |
| scroll down                                                 | rule       | 1 (was 1) |   0 (was 1) |  0.00 ms |
| click Save as                                               | screen     | 1 (was 1) |   0 (was 1) |  0.07 ms |
| دوس حفظ                                                     | screen     | 1 (was 1) |   0 (was 1) |  0.07 ms |
| click Delete                                                | screen     | 1 (was 1) |   0 (was 1) |  0.06 ms |
| what does this page say about the price?                    | answer     | 0 (was 0) |   1 (was 1) |  0.01 ms |

Across 19 requests: **3 model calls instead of 20**, and **1.6 ms** of deciding in total. At the 2-4 s measured for one round trip that is **6.0-12.0 s instead of 40-80 s**.

The baseline is the app as it is today: one round trip per step that changes
the screen, because the app will not choose a second point from a picture taken
before the change, and at least one round trip for every request. The deciding
time is measured on the machine the bench ran on, not estimated.

## Privacy

The question carries the window's control labels and the words of the request,
to the same provider the app already sends them to with a screenshot. Nothing
new leaves the computer, and no image does. The key is read from the app's
existing store, sent as a bearer token, and never written to a log.

## The landing check, and where it stops

The Windows test also decides three classes, performs the step, and reads the
window again. On a hosted Windows runner the pointer reaches the control's exact
centre (the row prints both rectangles) and the screen still does not change, on
two classes that decide correctly. Cursor moves work there; injected clicks do
not reach the desktop, which is what a non-interactive runner session does. The
landing therefore has to be checked on a logged-in Windows desktop - his own
machine, or any PC where the app runs as a normal user process - and not in CI.
The CI run still covers what it can: the tree is read, the decision is made, the
step is chosen, and nothing is sent when the tree has no such control.

## What these numbers do not say

- They are not a Windows measurement. The deciding is pure JavaScript and runs
  the same everywhere, but the wall clock above is computed from the 2-4 s per
  round trip measured on Mazen's machine, not timed on it.
- A rule can only be as good as the label the app publishes. A control the tree
  does not expose still needs the picture.
- The model tier's accuracy is not measured here. On a real machine it is one
  short call with no image; if it answers nothing, the request falls through to
  the old path.

## Several requests in one

"Open Settings then turn on Bluetooth" is cut at its connector. The first part
is answered by rule and the rest becomes a new request once the screen has
changed, so nothing after the first part is chosen from a screen that has not
changed yet. The cut is conservative on purpose: never inside quotes, and "and"
only when what follows starts with something to do, so "cut and paste" and
"Save as" stay whole.

## One plan for the whole request

The cascade answers one step. A request with several steps used to cost one
model call per step, because the app may not choose a point from a picture taken
before an earlier step changed the screen. `app/plan/` changes that:

- `plan.js` asks once, with the app name and the control list as words, and gets
  back an ordered list of steps. No picture is sent.
- `parse.js` rejects the whole plan before anything runs if a step names an
  action the app cannot carry out, a click without a target, or a step that
  cannot say what it expects. The steps the app already knows (`open`, `press`,
  `type`, `scroll`) go through the same `validate()` a model's steps go through.
- `run.js` re-grounds each step's target against the screen as it is now, acts
  through the control's own pattern, and checks the expectation itself. It asks
  the model again only when the screen does not have what the plan named, and
  then only once.
- `cache.js` keeps what worked per app and request for the rest of the session,
  so the second run costs no model call at all. A plan that fails is dropped
  rather than replayed.
- `index.js` is the wiring: rules first (the cascade), then one plan, then the
  run. A plan that cannot be made falls through to the old path with the
  picture, and a plan that stops after some steps says which part it did
  instead of reporting the request as done.

The comparison, from `node scripts/plan-bench.js` and printed in the CI log, on
"open Notepad and type hello, then open Explorer and go to Documents":

| build                         | model calls | steps run | plan right first time | seconds |
| ----------------------------- | ----------- | --------- | --------------------- | ------- |
| 0.9.14, one call per step     | 5           | 5         | yes                   | 10.0    |
| plan once, first run          | 1           | 5         | yes                   | 2.0     |
| plan once, same request again | 0           | 5         | yes                   | 0.0     |

The round trip is a parameter (2000 ms, the 2-4 s measured on his machine); the
step count, the plan and the checks are the same code the app runs.
`test/plan-windows.test.js` repeats the comparison against a real Notepad on a
Windows runner, with real UI Automation reads and real presses, so the local
work per step is a measured number and not an assumption.

## Next

- A "load more" or up-to-six-scroll search for a control that is out of view,
  as skyfall does.
- Cache the tree per app behind a UIA observer, so a repeated request in the
  same window does not read it again.
