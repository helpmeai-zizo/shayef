const test = require("node:test");
const assert = require("node:assert/strict");
const { hashBytes, hashPixels } = require("../app/screen-hash");

test("the same pixels give the same fingerprint, and one byte changes it", () => {
  const a = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(hashBytes(a), hashBytes(Uint8Array.from(a)));
  const b = Uint8Array.from(a);
  b[7] = 9;
  assert.notEqual(hashBytes(a), hashBytes(b));
  assert.notEqual(hashBytes(a), hashBytes(Uint8Array.from([1, 2, 3])));
});

test("a colour nobody could see still changes the fingerprint", () => {
  const one = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]);
  const two = new Uint8ClampedArray([10, 20, 31, 255, 40, 50, 60, 255]);
  assert.notEqual(hashPixels(one), hashPixels(two));
  assert.equal(hashPixels(one), hashPixels(new Uint8ClampedArray(one)));
});
