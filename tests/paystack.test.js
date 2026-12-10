import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { isValidWebhookSignature } from '../utils/paystack.js';

const secret = 'sk_test_unit_secret';
const body = Buffer.from('{"event":"charge.success","data":{"reference":"abc123"}}');

function signature(payload, key) {
  return crypto.createHmac('sha512', key).update(payload).digest('hex');
}

test('accepts a correctly signed raw body', () => {
  assert.equal(isValidWebhookSignature(body, signature(body, secret), secret), true);
});

test('rejects a signature made with the wrong secret', () => {
  assert.equal(isValidWebhookSignature(body, signature(body, 'wrong-secret'), secret), false);
});

test('rejects a body/signature mismatch', () => {
  const altered = Buffer.from('{"event":"charge.success","data":{"reference":"evil"}}');
  assert.equal(isValidWebhookSignature(body, signature(altered, secret), secret), false);
});

test('rejects malformed or missing inputs', () => {
  assert.equal(isValidWebhookSignature(body, 'not-a-hex-signature', secret), false);
  assert.equal(isValidWebhookSignature(body, null, secret), false);
  assert.equal(isValidWebhookSignature('string-not-buffer', signature(body, secret), secret), false);
  assert.equal(isValidWebhookSignature(body, signature(body, secret), null), false);
});
