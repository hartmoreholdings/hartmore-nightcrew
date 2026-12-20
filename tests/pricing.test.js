import test from 'node:test';
import assert from 'node:assert/strict';
import { sortedPrices, parseQty } from '../sample-service/pricing.js';

test('sortedPrices sorts prices numerically', () => {
  assert.deepStrictEqual(sortedPrices([10, 2, 30]), [2, 10, 30]);
});

test('parseQty parses a quantity with a leading zero', () => {
  assert.strictEqual(parseQty('08'), 8);
});

test('parseQty parses a quantity with a unit suffix', () => {
  assert.strictEqual(parseQty('10px'), 10);
});
