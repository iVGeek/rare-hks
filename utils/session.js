import crypto from 'crypto';

const SESSION_TTL = 24 * 60 * 60 * 1000;

/* Tokens are signed and self-contained: no in-memory session store, so they
   survive restarts and work across instances behind a load balancer. */

function secret() {
  return process.env.SESSION_SECRET
    || process.env.ADMIN_PASSWORD_HASH
    || process.env.ADMIN_PASSWORD
    || null;
}

function fingerprint(passwordHash, key) {
  return crypto.createHmac('sha256', key).update(String(passwordHash)).digest('hex').slice(0, 12);
}

function sign(body, key) {
  return crypto.createHmac('sha256', key).update(body).digest('base64url');
}

export function issueSession(admin) {
  const key = secret();
  if (!key) throw new Error('Session secret not configured');
  if (!admin || !admin.password_hash) throw new Error('Admin account required');

  const payload = {
    id: admin.id,
    u: admin.username,
    r: admin.role,
    v: fingerprint(admin.password_hash, key),
    exp: Date.now() + SESSION_TTL,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body, key)}`;
}

export function verifySession(token, admin) {
  const key = secret();
  if (!key || typeof token !== 'string' || !admin || !admin.password_hash) return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;

  const expected = Buffer.from(sign(body, key));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload.exp !== 'number' || Date.now() > payload.exp) return null;
  if (payload.id !== admin.id || payload.v !== fingerprint(admin.password_hash, key)) return null;

  return { id: payload.id, username: payload.u, role: payload.r };
}
