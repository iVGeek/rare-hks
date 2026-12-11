/* In-memory limiter by default; optional shared Supabase table when configured. */
import supabase from '../db/supabase.js';

export function createLimiter({ name = 'default', windowMs = 15 * 60 * 1000, max = 5 } = {}) {
  const hits = new Map();

  return async function check(key) {
    const now = Date.now();
    const k = `${name}:${key}`;

    if (supabase) {
      try {
        const since = new Date(now - windowMs).toISOString();
        // Best-effort shared counter: count rows in window then insert.
        const { data, error } = await supabase.from('rate_limits').select('id', { count: 'exact', head: false }).eq('key', k).gte('created_at', since);
        if (!error) {
          const count = Array.isArray(data) ? data.length : 0;
          if (count >= max) return { allowed: false, retryAfterMs: windowMs };
          await supabase.from('rate_limits').insert([{ key: k, created_at: new Date(now).toISOString() }]);
          return { allowed: true, retryAfterMs: 0 };
        }
      } catch {
        // fall back to memory
      }
    }

    let entry = hits.get(k);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      hits.set(k, entry);
    }
    if (entry.count >= max) {
      return { allowed: false, retryAfterMs: Math.max(0, windowMs - (now - entry.start)) };
    }
    entry.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  };
}
