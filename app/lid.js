// What a closed lid does on this machine, read from Windows' own power settings
// and never changed. The app cannot keep a laptop awake with the lid shut, so
// the honest thing is to say so once, in his words, and leave the setting to
// him: it is his machine, and a task that stops is not worth changing how his
// laptop behaves without asking.
const lidAction = [
  "4f971e89-eebd-4455-a8de-9e59040e7347",
  "5ca83367-6e45-459f-a27b-476b1d01c936",
];

// `powercfg /q` is translated on a translated Windows, so the labels are not
// read: the two setting indices are the only hex values in the lid block, AC
// first and DC second. 0 means nothing happens; anything else sleeps,
// hibernates or shuts down.
function read(text) {
  const found = [...String(text ?? "").matchAll(/0x0{7}([0-9a-f])/gi)].map(
    (one) => parseInt(one[1], 16),
  );
  if (found.length < 2) return null;
  return { ac: found[0], dc: found[1] };
}

// Whether closing the lid would stop a task that is running.
function stops(setting) {
  if (!setting) return false;
  return setting.ac !== 0 || setting.dc !== 0;
}

module.exports = { lidAction, read, stops };
