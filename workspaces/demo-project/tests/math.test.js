const test = require("node:test");
const assert = require("node:assert/strict");

const {
  add,
  multiply,
  divide,
} = require("../math");

test("add returns the sum", () => {
  assert.equal(add(10, 20), 30);
});

test("multiply returns the product", () => {
  assert.equal(multiply(5, 4), 20);
});

test("divide returns the quotient", () => {
  assert.equal(divide(20, 5), 4);
});


