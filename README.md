# شايف · Shayef

**A desktop agent for Windows that you talk to.** Say what you want done, or type it in the bar at the top of the screen, and Shayef does it: opens apps, presses buttons, types, scrolls and moves between windows. It shows what it is about to do, does it, and says what happened.

<p align="center">
  <img src="docs/social.png" width="600" alt="شايف — your computer, by voice. Say it or type it, and Shayef does it.">
</p>

- **One plan per request.** Shayef asks the model once for the whole sequence, then runs it and checks each step itself. A request it can answer from the screen alone, or from its own tables of keys and apps, costs no model call at all. The same request again in the same window costs nothing.
- **Rules first.** Keys, app names, scrolling and anything the window already names are answered without a model. The model is asked only when the screen does not say enough, and it is asked about the controls, not about a picture.
- **It stops rather than guesses.** Every step says what it expects to see. If a control is not on the screen, or a step changes nothing, Shayef stops and tells you which step and why.
- **It asks about almost nothing.** No confirmation between the steps of a plan. It stops to ask only for what cannot be taken back: money, deleting or overwriting, sending or publishing, installing or uninstalling, a command in a terminal, and recording the screen. That question offers **Always for this**, remembered per kind, and Settings has a row that puts the question back. Money is never remembered.
- **It keeps a record on your machine.** `plans.json` beside the app's settings holds the last planner answers, whether they passed the checks and why not. Nothing is uploaded.

## What it can do

|                              |                                                                       |
| ---------------------------- | --------------------------------------------------------------------- |
| Open and switch apps         | Notepad, Explorer, a browser, anything on the Start menu              |
| Press what the screen names  | Buttons, menu items, tabs, list items, checkboxes, sliders            |
| Type and edit                | Into the field you name, or the one the step before focused           |
| Move around                  | Scroll, press keys and chords, follow a menu that opens               |
| Several steps in one request | "Open Notepad and type hello, then open Explorer and go to Documents" |

## What it needs

- Windows 10 or 11, x64.
- One model connection: your own API key, a gateway, or a model on this computer. Nothing else is required, and a local model means no request leaves the machine.

## Install

Download the latest installer from [releases](https://github.com/helpmeai-zizo/shayef/releases/latest):

|               | Download                                                                                                                                                                                        | First launch                                                          |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Windows · x64 | [**Setup.exe**](https://github.com/helpmeai-zizo/shayef/releases/latest/download/Shayef-Setup.exe) · [ZIP](https://github.com/helpmeai-zizo/shayef/releases/latest/download/Shayef-win-x64.zip) | Run Setup. For the ZIP, extract the whole folder and open `شايف.exe`. |

The build is not code-signed, so Windows shows "Windows protected your PC" on the first run. That is the missing certificate, not a fault in the installer.

**Updating from an older build:** uninstall the old one first. Your settings, keys and the plan log stay where they are; the installer does not delete them.

## Use it

1. Press the shortcut, or click the bar, and say or type what you want.
2. Watch the bar: it says what it is doing, and the plan it made.
3. Press Stop, or say «وقف», at any point. Nothing after that is sent.

The bar stays out of the way at the top of the screen. It grows only when it has something to show: a plan, an answer, or a question about something irreversible.

### Several steps in one call

The slowest part of every request was the wait for the next picture. Shayef used to take one picture, press one control, and take another picture before it would press anything else, because it had no way to know that the second control was still the one it had chosen from the first picture. Now one picture can carry several clicks: before each press, Shayef proves the control under the point is still the same control it read from that picture, and the moment one is gone, or the window moved, the call stops there and names the step it refused. That is the trade, and it is real: the model chooses the whole group from a single picture, so it can still choose a control that is present and no longer the right one, the way a person reading a page once can misread what a click just changed. What is guaranteed is narrower than "always right": nothing is pressed unless it is the control that was read, and nothing after a refusal is pressed at all. Typing into a field that a click opens, choosing from a menu a click opens, and anything that depends on what the screen becomes still wait for the next picture. The setting «Do several steps at once» turns this off, and it is on by default; with it off, every click waits for a new picture again, which is slower and, in exactly one way, safer.

## Privacy

- The screen is read through Windows UI Automation, which returns the names and positions of controls. A picture is taken only when the controls cannot answer the request.
- What leaves the machine is the request, the names of the controls, and, only when it is needed, a picture of the window.
- Keys, the plan log and every setting stay in the app's folder on this computer.
- A local model keeps everything on the machine.

## Build from source

```
npm ci
npm start
```

The Windows installer is built by `npm run dist -- --win --publish never`. It needs the Windows toolchain for the speech servers and the controls helper; the helper is compiled from `app/controls/windows-helper.cs` before each release.

Tests: `npm run check` runs the formatter and the whole suite. The parts that need a desktop are skipped where there is none, and print their measurements into the build log.

## Licence

MIT. The original copyright notice in [LICENSE](LICENSE) is kept, as the licence requires.
