import test from 'node:test';
import assert from 'node:assert';
import { addItem, removeItem, lowStock } from '../sample-service/inventory.js';

// Test addItem
test('addItem adds item to stock', () => {
  const stock = {};
  const result = addItem(stock, 'SKU123', 10);
  assert.strictEqual(result, true);
  assert.strictEqual(stock['SKU123'], 10);
});

test('addItem returns false for non-positive quantity', () => {
  const stock = {};
  const result = addItem(stock, 'SKU123', 0);
  assert.strictEqual(result, false);
});

// Test removeItem
test('removeItem removes item from stock', () => {
  const stock = { 'SKU123': 10 };
  const result = removeItem(stock, 'SKU123', 5);
  assert.strictEqual(result, true);
  assert.strictEqual(stock['SKU123'], 5);
});

test('removeItem returns false for non-positive quantity', () => {
  const stock = { 'SKU123': 10 };
  const result = removeItem(stock, 'SKU123', 0);
  assert.strictEqual(result, false);
});

// Test lowStock
test('lowStock finds low stock items', () => {
  const stock = { 'SKU123': 5, 'SKU456': 20 };
  const result = lowStock(stock, 10);
  assert.deepStrictEqual(result, ['SKU123']);
});

test('lowStock returns empty array if no items are low', () => {
  const stock = { 'SKU123': 20 };
  const result = lowStock(stock, 10);
  assert.deepStrictEqual(result, []);
});