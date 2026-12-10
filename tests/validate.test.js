import test from 'node:test';
import assert from 'node:assert/strict';

import { cleanString, validateShipping, validateContact } from '../utils/validate.js';

const goodShipping = {
  name: '  Jane Doe  ',
  email: 'jane@example.com',
  phone: '  +254712345678 ',
  address: '  12 Nairobi Street ',
  city: ' Nairobi ',
  postalCode: ' 00100 ',
  notes: '  Leave at the gate ',
};

const goodContact = {
  name: '  Jane Doe ',
  email: 'jane@example.com',
  message: '  Do you ship to Mombasa?  ',
};

test('cleanString trims, returns empty for non-strings, and truncates', () => {
  assert.equal(cleanString('  hello world  '), 'hello world');
  assert.equal(cleanString('  hello world  ', 5), 'hello');

  for (const value of [null, undefined, 123, true, {}, []]) {
    assert.equal(cleanString(value), '');
  }

  assert.equal(cleanString('x'.repeat(600)).length, 500, 'default max length is 500');
  assert.equal(cleanString('x'.repeat(600), 10).length, 10);
});

test('validateShipping accepts a complete address and cleans its fields', () => {
  const result = validateShipping(goodShipping);

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.name, 'Jane Doe');
  assert.equal(result.value.email, 'jane@example.com');
  assert.equal(result.value.phone, '+254712345678');
  assert.equal(result.value.address, '12 Nairobi Street');
  assert.equal(result.value.city, 'Nairobi');
  assert.equal(result.value.country, 'Kenya', 'country defaults to Kenya');
  assert.equal(result.value.postalCode, '00100');
  assert.equal(result.value.notes, 'Leave at the gate');
});

test('validateShipping respects an explicitly supplied country', () => {
  const result = validateShipping({ ...goodShipping, country: ' Uganda ' });

  assert.equal(result.valid, true);
  assert.equal(result.value.country, 'Uganda');
});

test('validateShipping reports missing required fields', () => {
  const result = validateShipping({
    email: 'jane@example.com',
    phone: '+254712345678',
    address: '12 Nairobi Street',
    city: 'Nairobi',
  });

  assert.equal(result.valid, false);
  assert.ok(Array.isArray(result.errors));
  assert.ok(result.errors.length > 0);
  assert.ok(result.errors.every((error) => typeof error === 'string'));
  assert.ok(result.value && typeof result.value === 'object');
});

test('validateShipping rejects a malformed email', () => {
  const result = validateShipping({ ...goodShipping, email: 'not-an-email' });

  assert.equal(result.valid, false);
  assert.ok(result.errors.length > 0);
});

test('validateContact accepts a complete message and cleans its fields', () => {
  const result = validateContact(goodContact);

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.name, 'Jane Doe');
  assert.equal(result.value.email, 'jane@example.com');
  assert.equal(result.value.message, 'Do you ship to Mombasa?');
});

test('validateContact rejects missing fields and malformed emails', () => {
  const missing = validateContact({ name: 'Jane', email: 'jane@example.com' });
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.length > 0);

  const badEmail = validateContact({ ...goodContact, email: 'nope' });
  assert.equal(badEmail.valid, false);
  assert.ok(badEmail.errors.length > 0);
});
