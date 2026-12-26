// One door for the cascade: what it decides, and how the app asks it to.
const decide = require("./decide");
const model = require("./model");
const rules = require("./rules");
const run = require("./run");

module.exports = {
  decide: decide.decide,
  describe: decide.describe,
  elements: decide.elements,
  expectationFor: decide.expectationFor,
  plain: decide.plain,
  model,
  pick: decide.pick,
  rules,
  run,
};
