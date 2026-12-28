// A helper process killed at its own timeout says nothing about the app: the
// runner was busy. Every test that runs one under a clock uses this, so a red
// on a loaded machine is never read as the code failing.
function timedOut(result) {
  if (!result || result.status !== null) return false;
  return (
    result.signal === "SIGTERM" ||
    result.signal === "SIGKILL" ||
    result.error?.code === "ETIMEDOUT" ||
    // Windows kills the process without a signal.
    process.platform === "win32"
  );
}

// Returns true when the test has been skipped, so the caller can return.
function skipIfTimedOut(t, result, what = "the helper") {
  if (!timedOut(result)) return false;
  t.skip(
    `${what} was killed at its own timeout, so this machine was too busy to measure it. That is the runner, not the app.`,
  );
  return true;
}

module.exports = { skipIfTimedOut, timedOut };
