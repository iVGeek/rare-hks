import test from 'node:test';
import assert from 'node:assert/strict';

import { createLimiter } from '../utils/rateLimit.js';

test('createLimiter returns a limiter function', () => {
  assert.equal(typeof createLimiter, 'function');
  assert.equal(typeof createLimiter({ windowMs: 1000, max: 2 }), 'function');
});

test('the limiter allows up to max calls per key and then blocks', () => {
  const limiter = createLimiter({ windowMs: 60_000, max: 2 });

  const first = limiter('ip-allow-block');
  const second = limiter('ip-allow-block');
  const third = limiter('ip-allow-block');

  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterMs > 0, 'a blocked call reports a positive retry delay');
});

test('retryAfterMs is always a non-negative number', () => {
  const limiter = createLimiter({ windowMs: 60_000, max: 1 });

  const allowed = limiter('ip-retry-allowed');
  const blocked = limiter('ip-retry-blocked');

  assert.equal(typeof allowed.retryAfterMs, 'number');
  assert.ok(allowed.retryAfterMs >= 0);
  assert.equal(typeof blocked.retryAfterMs, 'number');
  assert.ok(blocked.retryAfterMs >= 0);
});

test('limits are tracked independently per key', () => {
  const limiter = createLimiter({ windowMs: 60_000, max: 1 });

  assert.equal(limiter('alice').allowed, true);
  assert.equal(limiter('bob').allowed, true);
  assert.equal(limiter('alice').allowed, false);
  assert.equal(limiter('bob').allowed, false);
});

test('a key is allowed again after its window elapses', async () => {
  const windowMs = 60;
  const limiter = createLimiter({ windowMs, max: 1 });
  const key = 'ip-expiry';

  assert.equal(limiter(key).allowed, true);
  assert.equal(limiter(key).allowed, false);

  await new Promise((resolve) => setTimeout(resolve, windowMs + 120));

  assert.equal(limiter(key).allowed, true);
});
