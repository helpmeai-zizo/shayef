// A task can take a while, and a machine that sleeps in the middle of one stops
// it. This holds the screen awake for exactly as long as a task is running, and
// lets go once, on whichever way out comes first: the end, Stop, an error, or
// the app closing.
function create({ start, stop, held = () => false } = {}) {
  let id = null;
  return {
    hold() {
      if (id !== null || held()) return false;
      const made = start();
      id = made === undefined ? true : made;
      return true;
    },
    release() {
      if (id === null) return false;
      const was = id;
      id = null;
      stop(was === true ? undefined : was);
      return true;
    },
    holding: () => id !== null,
  };
}

module.exports = { create };
