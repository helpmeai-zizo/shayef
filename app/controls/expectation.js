// What the model said should be true after a step, checked against the control
// list the app already reads. No second model call and no picture: either the
// named control is in the window now or it is not.
function verdict(names, list) {
  if (!Array.isArray(list) || !list.length) return "";
  const seen = Array.isArray(names) ? new Set(names) : null;
  return list
    .map(({ control, appears }) => {
      if (!seen) return `Could not check "${control}": no control list.`;
      const there = seen.has(control);
      if (appears && there) return `Checked: "${control}" appeared.`;
      if (appears)
        return `Checked: "${control}" did not appear. The window shows: ${
          [...seen].slice(0, 8).join(", ") || "no named controls"
        }.`;
      if (!there) return `Checked: "${control}" is gone.`;
      return `Checked: "${control}" is still there.`;
    })
    .join(" ");
}
module.exports = { verdict };
