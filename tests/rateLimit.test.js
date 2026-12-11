import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from '../utils/rateLimit.js';

test('createLimiter returns a limiter function', () => {
  assert.equal(typeof createLimiter, 'function');
  assert.equal(typeof createLimiter({ windowMs: 1000, max: 2 }), 'function');
});

test('the limiter allows up to max calls per key and then blocks', async () => {
  const limiter = createLimiter({ windowMs: 60_000, max: 2 });
  const first = await limiter('ip-allow-block');
  const second = await limiter('ip-allow-block');
  const third = await limiter('ip-allow-block');
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterMs > 0);
});

test('retryAfterMs is always a non-negative number', async () => {
  const limiter = createLimiter({ windowMs: 60_000, max: 1 });
  const allowed = await limiter('ip-retry-allowed');
  const blocked = await limiter('ip-retry-blocked');
  assert.equal(typeof allowed.retryAfterMs, 'number');
  assert.ok(allowed.retryAfterMs >= 0);
  assert.equal(typeof blocked.retryAfterMs, 'number');
  assert.ok(blocked.retryAfterMs >= 0);
});

test('limits are tracked independently per key', async () => {
  const limiter = createLimiter({ windowMs: 60_000, max: 1 });
  assert.equal((await limiter('alice')).allowed, true);
  assert.equal((await limiter('bob')).allowed, true);
  assert.equal((await limiter('alice')).allowed, false);
  assert.equal((await limiter('bob')).allowed, false);
});

test('a key is allowed again after its window elapses', async () => {
  const windowMs = 60;
  const limiter = createLimiter({ windowMs, max: 1 });
  const key = 'ip-expiry';
  assert.equal((await limiter(key)).allowed, true);
  assert.equal((await limiter(key)).allowed, false);
  await new Promise((resolve) => setTimeout(resolve, windowMs + 120));
  assert.equal((await limiter(key)).allowed, true);
});
