import test from 'node:test';
import assert from 'node:assert/strict';
import { sortedWeights, parcelQty, isEmpty } from '../sample-service/shipping.js';

test('sortedWeights sorts weights numerically', () => {
  assert.deepStrictEqual(sortedWeights([10, 2, 30]), [2, 10, 30]);
});

test('parcelQty parses a quantity with a leading zero', () => {
  assert.strictEqual(parcelQty('08'), 8);
});

test('isEmpty returns true for zero', () => {
  assert.strictEqual(isEmpty(0), true);
});

test('isEmpty returns false for a positive count', () => {
  assert.strictEqual(isEmpty(2), false);
});
