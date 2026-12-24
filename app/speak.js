// Speaks a reply with the computer's own voices.
//
// Windows ships Arabic (Egypt) voices with the Arabic language pack, and
// Chromium reaches them through the Web Speech API, so this costs no download
// and no request: the words never leave the computer. A computer without an
// Arabic voice cannot say them, and `speak` says so by returning false rather
// than pretending.
(function (root) {
  const synth =
    typeof root.speechSynthesis === "undefined" ? null : root.speechSynthesis;

  function arabicVoice() {
    if (!synth) return null;
    const all = synth.getVoices() || [];
    // Egypt first, then any Arabic voice: an Egyptian voice is the one he asked
    // for, and another Arabic voice is closer than silence.
    return (
      all.find((voice) => /^ar[-_]?eg\b/i.test(voice.lang)) ||
      all.find((voice) => /^ar\b/i.test(voice.lang)) ||
      null
    );
  }

  function speak(text, { cancel = true } = {}) {
    if (!synth || !text) return false;
    const voice = arabicVoice();
    if (!voice) return false;
    if (cancel) synth.cancel();
    const line = new root.SpeechSynthesisUtterance(text);
    line.voice = voice;
    line.lang = voice.lang;
    line.rate = 1;
    synth.speak(line);
    return true;
  }

  root.speakArabic = speak;
  root.hasArabicVoice = () => !!arabicVoice();
})(typeof window === "undefined" ? globalThis : window);
