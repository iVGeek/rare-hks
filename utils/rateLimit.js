/* Small in-memory limiter. Suitable for a single app instance (see README). */

export function createLimiter({ windowMs = 15 * 60 * 1000, max = 5 } = {}) {
  const hits = new Map();

  return function check(key) {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      hits.set(key, entry);
    }

    if (entry.count >= max) {
      return { allowed: false, retryAfterMs: Math.max(0, windowMs - (now - entry.start)) };
    }
    entry.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  };
}
