import assert from "node:assert/strict";
import { add, multiply, subtract } from "./src/math.ts";

assert.equal(add(2, 3), 5);
assert.equal(multiply(2, 3), 6);
assert.equal(subtract(7, 4), 3);

console.log("All math function tests passed.");

import { divide } from "./src/math.ts";
assert.equal(divide(8, 2), 4);
