import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveItems } from '../utils/pricing.js';

const products = [
  { id: 'jungle-green', name: 'Jungle Green', price: 2500, image: 'https://example.com/jungle.png' },
  { id: 'blood-blue', name: 'Blood & Blue', price: 4500, image: 'https://example.com/blood.png' },
];

test('resolveItems looks up productId and defaults quantity to 1', () => {
  const result = resolveItems([{ productId: 'jungle-green' }], products);

  assert.ok(!result.error);
  assert.equal(result.total, 2500);
  assert.equal(result.items.length, 1);

  const item = result.items[0];
  assert.equal(item.id, 'jungle-green');
  assert.equal(item.name, 'Jungle Green');
  assert.equal(item.price, 2500);
  assert.equal(item.quantity, 1);
  assert.equal(item.image, 'https://example.com/jungle.png');
});

test('resolveItems also accepts items using the id key', () => {
  const result = resolveItems(
    [{ id: 'jungle-green', quantity: 2 }, { productId: 'blood-blue', quantity: 1 }],
    products,
  );

  assert.ok(!result.error);
  assert.equal(result.total, 2500 * 2 + 4500);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].quantity, 2);
  assert.equal(result.items[1].quantity, 1);
});

test('resolveItems ignores client-supplied price, amount, name and image', () => {
  const result = resolveItems(
    [{
      productId: 'jungle-green',
      quantity: 2,
      price: 1,
      amount: 1,
      name: 'Hacked Name',
      image: 'https://evil.example.com/x.png',
    }],
    products,
  );

  assert.equal(result.total, 5000);
  assert.equal(result.items[0].price, 2500);
  assert.equal(result.items[0].name, 'Jungle Green');
  assert.equal(result.items[0].image, 'https://example.com/jungle.png');
});

test('resolveItems returns an error and an empty result for unknown product ids', () => {
  const result = resolveItems([{ productId: 'does-not-exist', quantity: 2 }], products);

  assert.ok(result.error);
  assert.equal(typeof result.error, 'string');
  assert.equal(result.total, 0);
  assert.deepEqual(result.items, []);
});

test('resolveItems clamps quantities to integers in the range 1..10', () => {
  const result = resolveItems(
    [
      { productId: 'jungle-green', quantity: 0 },
      { productId: 'jungle-green', quantity: -5 },
      { productId: 'jungle-green', quantity: 99 },
      { productId: 'jungle-green', quantity: 'abc' },
    ],
    products,
  );

  assert.deepEqual(result.items.map((item) => item.quantity), [1, 1, 10, 1]);
  assert.equal(result.total, 2500 * 13);
});

test('resolveItems normalizes a fractional quantity to an integer in range', () => {
  const result = resolveItems([{ productId: 'jungle-green', quantity: 3.7 }], products);
  const quantity = result.items[0].quantity;

  assert.equal(Number.isInteger(quantity), true);
  assert.ok(quantity >= 1 && quantity <= 10);
});

test('resolveItems handles an empty cart', () => {
  const result = resolveItems([], products);

  assert.ok(!result.error);
  assert.equal(result.total, 0);
  assert.deepEqual(result.items, []);
});
