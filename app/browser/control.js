// Runs in a private Chromium world. Only names needed for the search enter
// before approval. Field contents, page data and DOM references stay here.
// A control that is in the page but below the fold is not missing. This pass
// only scrolls, before anything starts watching the page for changes: a scroll
// during the search would look like the page moving under the control.
function reveal(action, name, origin, scope) {
  // A form label usually ends in a colon and often marks a required field
  // with an asterisk. A person says the words, so compare the words.
  const normalize = (s) =>
    s
      .trim()
      .replace(/\s+/gu, " ")
      .normalize()
      .toLowerCase()
      .replace(/[\s:：*]+$/u, "");
  const wanted = normalize(name);
  const buttons =
    "[type=button], [type=submit], [type=reset], [type=checkbox], [type=radio]";
  const selector = {
    type: `input:not(${buttons}), textarea`,
    select: "select",
    click: `button, a[href], input:is(${buttons}), [role=button], [role=link], [role=menuitem]`,
  }[action];
  if (!selector) return "none";
  const matches = [];
  for (const el of document.querySelectorAll(selector)) {
    const label =
      el.getAttribute("aria-label") ||
      (el.labels?.length
        ? Array.from(el.labels, (one) => one.textContent).join(" ")
        : el.placeholder || el.textContent);
    if (!label || normalize(label) !== wanted) continue;
    if (
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue;
    matches.push(el);
  }
  if (!matches.length) return "none";
  if (matches.length > 1) return "several";
  matches[0].scrollIntoView({ block: "center", inline: "center" });
  return "scrolled";
}

// `reveal` is the second look: a control that is in the page but below the fold
// is scrolled into view instead of being called missing. A person scrolls to
// what they want to press; so does this.
function locate(action, name, origin, scope, choice, reveal) {
  // A form label usually ends in a colon and often marks a required field
  // with an asterisk. A person says the words, so compare the words.
  const normalize = (s) =>
    s
      .trim()
      .replace(/\s+/gu, " ")
      .normalize()
      .toLowerCase()
      .replace(/[\s:：*]+$/u, "");
  const wanted = normalize(name);
  const inside = scope && normalize(scope);
  const optionName = choice && normalize(choice);
  // A search field and its submit button often share the same label.
  // Require uniqueness among controls for the requested action.
  const buttons =
    "[type=button], [type=submit], [type=reset], [type=checkbox], [type=radio]";
  const selector = {
    type: `input:not(${buttons}), textarea`,
    select: "select",
    click: `button, a[href], input:is(${buttons}), [role=button], [role=link], [role=menuitem]`,
  }[action];
  const visible = (el) =>
    el instanceof HTMLElement &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const unavailable = "[contenteditable],[inert],[aria-hidden=true i]";
  function kind(el) {
    if (el.closest(unavailable)) return;
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement
    ) {
      const type = el.type;
      if (action === "click") {
        if (["button", "submit", "reset"].includes(type)) return "button";
        if (["checkbox", "radio"].includes(type)) return type;
        return;
      }
      if (
        !["", "on", "off"].includes(el.autocomplete) ||
        /pass(word|code)?|pin\b|card|\bcc-|cvv|cvc|secret|token|one.time|\botp\b|verification/i.test(
          el.name + " " + el.id + " " + name,
        )
      )
        return;
      if (action === "select")
        return type === "select-one" && el.size <= 1 ? "select" : undefined;
      if (
        !["text", "search", "textarea"].includes(type) ||
        el.readOnly ||
        getComputedStyle(el).webkitTextSecurity !== "none"
      )
        return;
      return "field";
    }
    if (el instanceof HTMLAnchorElement) {
      // A link that leaves the site is not missing and not ambiguous. It is
      // there, and it is one this window will not press, so say that.
      if (
        el.origin !== origin ||
        el.hasAttribute("download") ||
        (el.target && el.target !== "_self")
      )
        return "offsite";
      return "link";
    }
    if (el instanceof HTMLButtonElement || el.getAttribute("role") === "button")
      return "button";
    if (el.getAttribute("role") === "link") return "link";
    if (el.getAttribute("role") === "menuitem") return "menuitem";
  }

  // A label can wrap an editable control. Do not read the field, even if it
  // sits inside an element that provides the label for another control.
  function labelText(el) {
    if (!el) return "";
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const parts = [];
    let n = 0;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (++n > 256) throw Error();
      if (
        node.parentElement.closest(
          "textarea,input,select,[contenteditable],script,style,[hidden],[aria-hidden=true i]",
        )
      )
        continue;
      parts.push(node.data);
    }
    return parts.join(" ");
  }
  function label(el, group = false) {
    const ref = el.getAttribute("aria-labelledby")?.trim();
    if (ref)
      return ref
        .split(/\s+/)
        .map((id) => labelText(document.getElementById(id)))
        .join(" ");
    const aria = el.getAttribute("aria-label");
    if (aria) return aria;
    if (group) {
      // Never search arbitrary row text. Only its own heading can name it.
      const headers = el.querySelectorAll(
        ":scope > :is(legend, h1, h2, h3, h4, h5, h6, [role=heading], th[scope=row], [role=rowheader])",
      );
      return headers.length === 1 && visible(headers[0])
        ? labelText(headers[0])
        : "";
    }
    if (el.labels?.length) return Array.from(el.labels, labelText).join(" ");
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
      return el.placeholder;
    return labelText(el);
  }

  // Nested modal dialogs restrict interaction to the innermost one. A
  // second unrelated modal makes the current interaction scope ambiguous.
  function activeRoot() {
    let root = document;
    for (const el of document.querySelectorAll(
      "dialog:modal, [aria-modal=true i]:is(dialog, [role=dialog], [role=alertdialog])",
    )) {
      if (!visible(el)) continue;
      if (!root.contains(el)) return null;
      root = el;
    }
    return root;
  }
  const root = activeRoot();
  if (!root) return null;
  function container() {
    if (!scope) return root;
    const groups = root.querySelectorAll(
      "section, article, form, fieldset, tr, dialog, [role=region], [role=group], [role=row], [role=dialog], [role=alertdialog]",
    );
    if (groups.length > 500) return null;
    let match;
    for (const el of root === document ? groups : [root, ...groups]) {
      if (!visible(el) || el.closest(unavailable)) continue;
      if (normalize(label(el, true)) !== inside) continue;
      if (match) return null;
      match = el;
    }
    return match;
  }

  function optionFor(el) {
    if (el.options.length > 500) return null;
    let match;
    for (const option of el.options) {
      if (normalize(option.label) !== optionName) continue;
      if (
        match ||
        option.matches(":disabled") ||
        option.closest("[hidden],[aria-disabled=true i],[aria-hidden=true i]")
      )
        return null;
      // Native menu entries have no layout box while collapsed. Check the
      // style of both the entry and its optional group, not its rectangle.
      for (let node = option; node && node !== el; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (
          style.display === "none" ||
          style.visibility !== "visible" ||
          style.opacity === "0"
        )
          return null;
      }
      match = option;
    }
    return match;
  }

  function stateOf(el, role) {
    if (role === "select") return el.selectedIndex;
    if (role === "checkbox" || role === "radio") return el.checked;
    if (role === "button" || role === "menuitem") {
      const expanded = el.getAttribute("aria-expanded");
      if (expanded === "true" || expanded === "false")
        return expanded === "true";
    }
  }

  const focus = document.activeElement;
  const address = location.href;
  let stale = false;
  // Seen in the page, but off the screen it was read on.
  let offscreen = false;
  // Seen in the page, but not a control this window may press: a link that
  // leaves the site, a download, a new tab. It is there, so say that.
  let offsite = false;
  // undefined means nothing has appeared yet. null is an unsafe or ambiguous
  // match, which ends discovery even if one of the matches later disappears.
  function find() {
    if (
      stale ||
      location.origin !== origin ||
      location.href !== address ||
      document.activeElement !== focus ||
      window !== top ||
      document.visibilityState !== "visible" ||
      activeRoot() !== root
    )
      return null;
    const group = container();
    if (!group) return group;
    const nodes = group.querySelectorAll(selector);
    if (nodes.length > 2000) return null;
    let result;
    for (const el of nodes) {
      if (!visible(el) || normalize(label(el)) !== wanted) continue;
      const { x, y, width, height } = el.getBoundingClientRect();
      if (
        width < 3 ||
        height < 3 ||
        x + width <= 0 ||
        y + height <= 0 ||
        x >= innerWidth ||
        y >= innerHeight
      ) {
        // In the page but not on the screen. On the second look it is brought
        // into view, and the frame after that finds it where it now is.
        if (reveal) {
          offscreen = true;
          el.scrollIntoView({ block: "center", inline: "center" });
        }
        continue;
      }
      const role = kind(el);
      if (role === "offsite") {
        offsite = true;
        continue;
      }
      if (!role || result) return null;
      const option = action === "select" ? optionFor(el) : undefined;
      if (option === null) return null;
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      const ready =
        !el.matches(":disabled") &&
        !el.closest("[aria-disabled=true i], [aria-busy=true i]") &&
        x >= 0 &&
        y >= 0 &&
        x + width <= innerWidth &&
        y + height <= innerHeight &&
        !!hit &&
        el.contains(hit) &&
        hit.closest(selector) === el &&
        (action !== "select" || !!option);
      result = {
        el,
        group,
        option,
        ready,
        state: stateOf(el, role),
        info: {
          role,
          x,
          y,
          width,
          height,
          viewportWidth: innerWidth,
          viewportHeight: innerHeight,
        },
      };
    }
    // Nothing pressable was in view. If the page does hold it, say so rather
    // than calling it missing or ambiguous.
    if (!result && offscreen) return { offscreen: true };
    if (!result && offsite) return { offsite: true };
    return result;
  }

  const invalidate = () => {
    stale = true;
  };
  const events = [
    "keydown",
    "pointerdown",
    "wheel",
    "input",
    "change",
    "scroll",
    "paste",
    "drop",
    "pagehide",
  ];
  for (const type of events) window.addEventListener(type, invalidate, true);
  const observer = new MutationObserver(invalidate);
  let target, cancelWait;
  const timer = setTimeout(release, 30000);
  function release() {
    clearTimeout(timer);
    stale = true;
    cancelWait?.();
    observer.disconnect();
    for (const type of events)
      window.removeEventListener(type, invalidate, true);
  }
  function same(a, b) {
    return (
      a?.ready &&
      b?.ready &&
      a.el === b.el &&
      a.group === b.group &&
      a.option === b.option &&
      a.state === b.state &&
      Object.keys(a.info).every((k) => a.info[k] === b.info[k])
    );
  }

  // Only read-only checks may wait. Returning undefined asks for another
  // frame. Stop, timeout and exceptions all end the wait without input.
  function waitFrames(ms, probe) {
    return new Promise((resolve) => {
      let frame;
      const timeout = setTimeout(() => finish(null), ms);
      function finish(result) {
        clearTimeout(timeout);
        cancelAnimationFrame(frame);
        cancelWait = undefined;
        resolve(result);
      }
      function inspect() {
        let result;
        try {
          result = probe();
        } catch {
          return finish(null);
        }
        if (result !== undefined) return finish(result);
        frame = requestAnimationFrame(inspect);
      }
      cancelWait = () => finish(null);
      frame = requestAnimationFrame(inspect);
    });
  }

  // Once seen, neither the control nor its group may be swapped out.
  // Two successive frames must agree before review.
  function ready() {
    const said = wait();
    return said;
  }
  function wait() {
    let last;
    return (
      waitFrames(1500, () => {
        const now = find();
        if (
          now === null ||
          (last &&
            (now?.el !== last.el ||
              now.group !== last.group ||
              (last.option && last.option !== now.option)))
        )
          return null;
        if (same(last, now)) {
          target = now;
          observer.observe(target.el, {
            attributes: true,
            childList: true,
            characterData: true,
            subtree: true,
          });
          for (let a = target.el.parentElement; a; a = a.parentElement)
            observer.observe(a, { attributes: true, childList: true });
          return target.info;
        }
        last = now;
      }) ?? null
    );
  }

  // A page can accept the event and put the old selection back on the
  // next paint. Read the original node only. Never replay an input.
  async function confirm(check) {
    let matched = false;
    const confirmed = await waitFrames(450, () => {
      if (!target.el.isConnected) return false;
      const now = check();
      if (now && matched) return true;
      matched = now;
    });
    return confirmed === true ? true : "unconfirmed";
  }

  // Why nothing was pressable, asked only when the search came up empty:
  // nothing in the page, several that fit, or the one that fits is off screen.
  function reason() {
    // The page or the window moved out from under the control between the
    // search and the press. That is not the same as it never being there.
    if (
      stale ||
      location.origin !== origin ||
      location.href !== address ||
      document.activeElement !== focus ||
      window !== top ||
      document.visibilityState !== "visible" ||
      activeRoot() !== root
    )
      return "changed";
    const group = container();
    if (!group) return "none";
    let count = 0;
    let off = false;
    let offsite = false;
    for (const el of group.querySelectorAll(selector)) {
      if (!visible(el) || normalize(label(el)) !== wanted) continue;
      const role = kind(el);
      if (role === "offsite") {
        offsite = true;
        continue;
      }
      count++;
      const { x, y, width, height } = el.getBoundingClientRect();
      if (
        width < 3 ||
        height < 3 ||
        x + width <= 0 ||
        y + height <= 0 ||
        x >= innerWidth ||
        y >= innerHeight
      )
        off = true;
    }
    if (!count) {
      // Nothing here, and the page keeps part of itself in frames. That is the
      // honest answer: the thing may well be on the screen, just not somewhere
      // this window will reach.
      if (document.querySelector("iframe, frame")) return "frame";
      return offsite ? "offsite" : "none";
    }
    if (count > 1) return "several";
    if (off) return "offscreen";
    // There, on the screen, and something else is lying on top of it. It is
    // not missing, so do not say it is; the person can move what covers it.
    const under = [...group.querySelectorAll(selector)].filter(
      (el) => visible(el) && normalize(label(el)) === wanted,
    );
    if (
      under.length === 1 &&
      kind(under[0]) &&
      (() => {
        const { x, y, width, height } = under[0].getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        return !hit || !under[0].contains(hit);
      })()
    )
      return "covered";
    // There, visible, and switched off. Not missing, so do not say it is.
    const only = [...group.querySelectorAll(selector)].find(
      (el) => visible(el) && normalize(label(el)) === wanted,
    );
    if (only && kind(only) && only.matches(":disabled, [aria-disabled=true i]"))
      return "blocked";
    // A field it will not type into: a password, a card, a read-only box.
    if (only && !kind(only)) return "private";
    return "none";
  }

  return {
    ready,
    reason,
    release,
    current() {
      return !!target && same(target, find());
    },
    commit(text, until) {
      if (!this.current() || Date.now() > until) return false;
      release();
      const { el, option, state, info } = target;
      if (action === "click") {
        HTMLElement.prototype.click.call(el);
        if (typeof state === "boolean") {
          const expected = info.role === "radio" || !state;
          return confirm(() => stateOf(el, info.role) === expected);
        }
      } else if (action === "select") {
        if (!option || text !== choice) return false;
        const selected = () =>
          el.isConnected &&
          el.options[el.selectedIndex] === option &&
          normalize(option.label) === optionName;
        if (selected()) return confirm(selected);
        el.selectedIndex = option.index;
        el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        if (!selected()) return "unconfirmed";
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return confirm(selected);
      } else {
        if (el.maxLength >= 0 && text.length > el.maxLength) return false;
        if (el instanceof HTMLInputElement && /[\r\n]/.test(text)) return false;
        const proto =
          el instanceof HTMLInputElement
            ? HTMLInputElement.prototype
            : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
        el.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertReplacementText",
          }),
        );
      }
      return true;
    },
  };
}
module.exports = { locate, reveal };
