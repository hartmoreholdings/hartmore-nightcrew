import test from 'node:test';
import assert from 'node:assert/strict';
import { stockState } from '../sample-service/labels.js';

test('stockState labels positive quantities as in-stock', () => {
  assert.strictEqual(stockState(5), 'in-stock');
});

test('stockState labels zero as out', () => {
  assert.strictEqual(stockState(0), 'out');
});

test('stockState labels NaN as unknown', () => {
  assert.strictEqual(stockState(NaN), 'unknown');
});
