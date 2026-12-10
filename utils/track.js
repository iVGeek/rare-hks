import crypto from 'crypto';

function secret() {
  return process.env.SESSION_SECRET
    || process.env.ADMIN_PASSWORD_HASH
    || process.env.ADMIN_PASSWORD
    || null;
}

export function makeTrackingToken(orderId) {
  const key = secret();
  if (!key || !orderId) return null;
  const id = String(orderId);
  const sig = crypto.createHmac('sha256', key).update(`track:${id}`).digest('base64url').slice(0, 24);
  return `${Buffer.from(id, 'utf8').toString('base64url')}.${sig}`;
}

export function readTrackingToken(token) {
  const key = secret();
  if (!key || typeof token !== 'string') return null;
  const [idPart, sig] = token.split('.');
  if (!idPart || !sig) return null;
  let orderId;
  try { orderId = Buffer.from(idPart, 'base64url').toString('utf8'); } catch { return null; }
  if (!orderId) return null;
  const expected = crypto.createHmac('sha256', key).update(`track:${orderId}`).digest('base64url').slice(0, 24);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return orderId;
}
