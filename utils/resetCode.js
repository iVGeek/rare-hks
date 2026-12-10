import crypto from 'crypto';

const WINDOW_MS = 15 * 60 * 1000;

function key() {
  return process.env.SESSION_SECRET
    || process.env.ADMIN_PASSWORD_HASH
    || process.env.ADMIN_PASSWORD
    || null;
}

/* A 6-digit code derived from the admin identity, current time window and
   password hash. No server-side storage, so codes work across instances and
   survive restarts; changing the password invalidates them immediately. */
export function generateResetCode(email, admin) {
  const secret = key();
  if (!secret || !admin || !admin.id || !admin.password_hash) return null;

  const window = Math.floor(Date.now() / WINDOW_MS);
  const material = `${String(email).toLowerCase()}:${admin.id}:${window}:${admin.password_hash}`;
  const digest = crypto.createHmac('sha256', secret).update(material).digest();
  return String(digest.readUInt32BE(0) % 1000000).padStart(6, '0');
}

/* Accepts the current window and the previous one (15–30 minutes of validity). */
export function isValidResetCode(email, admin, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  const secret = key();
  if (!secret || !admin || !admin.id || !admin.password_hash) return false;

  const currentWindow = Math.floor(Date.now() / WINDOW_MS);
  for (const window of [currentWindow, currentWindow - 1]) {
    const material = `${String(email).toLowerCase()}:${admin.id}:${window}:${admin.password_hash}`;
    const digest = crypto.createHmac('sha256', secret).update(material).digest();
    const expected = String(digest.readUInt32BE(0) % 1000000).padStart(6, '0');
    if (code === expected) return true;
  }
  return false;
}
