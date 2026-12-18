import test from 'node:test';
import assert from 'node:assert/strict';
import { restockOrder, stockLabel } from '../sample-service/restock.js';

test('restockOrder sorts quantities numerically', () => {
  assert.deepStrictEqual(restockOrder([10, 2, 30]), [2, 10, 30]);
});

test('stockLabel returns counted for 5', () => {
  assert.strictEqual(stockLabel(5), 'counted');
});

test('stockLabel returns unknown for NaN', () => {
  assert.strictEqual(stockLabel(NaN), 'unknown');
});
