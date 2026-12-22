import test from 'node:test';
import assert from 'node:assert/strict';
import { nextTicket, isReady } from '../sample-service/queue.js';

test('nextTicket returns the lowest ticket number', () => {
  assert.strictEqual(nextTicket([10, 2, 30]), 2);
});

test('isReady returns false for zero', () => {
  assert.strictEqual(isReady(0), false);
});

test('isReady returns true for a positive count', () => {
  assert.strictEqual(isReady(3), true);
});
