import assert from "node:assert/strict";
import { test } from "node:test";
import { convertInrToUsd, convertUsdToInr } from "../../src/utils/currency.js";

test("converts using the configured rate and rounds USD to two decimal places", () => {
  assert.equal(convertInrToUsd(100, 80), 1.25);
  assert.equal(convertInrToUsd(100, 87), 1.15);
  assert.equal(convertUsdToInr(1.25, 80), 100);
});

test("rejects nonnumeric and nonpositive amounts", () => {
  assert.equal(convertInrToUsd("bad amount"), 0);
  assert.equal(convertUsdToInr(-1), 0);
});
