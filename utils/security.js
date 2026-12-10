import crypto from 'crypto';

const SCRYPT_KEYLEN = 64;
const LEGACY_SHA256 = /^[a-f0-9]{64}$/i;
const HEX = /^[a-f0-9]+$/i;

/* Passwords are stored as `scrypt:<saltHex>:<keyHex>`. Legacy SHA-256 hashes
   are still accepted so existing installs keep working after an upgrade. */

export async function hashPassword(plain) {
  if (typeof plain !== 'string' || !plain) throw new Error('Password required');
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await new Promise((resolve, reject) => {
    crypto.scrypt(plain, salt, SCRYPT_KEYLEN, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
  return `scrypt:${salt}:${key.toString('hex')}`;
}

function parseStored(stored) {
  if (typeof stored !== 'string') return null;
  if (stored.startsWith('scrypt:')) {
    const [, salt, hash] = stored.split(':');
    if (!salt || !hash || !HEX.test(salt) || !HEX.test(hash)) return null;
    return { scheme: 'scrypt', salt, hash };
  }
  if (LEGACY_SHA256.test(stored)) return { scheme: 'sha256', hash: stored };
  return null;
}

function constantTimeEqual(a, b) {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export async function verifyPassword(plain, stored) {
  const parsed = parseStored(stored);
  if (!parsed || typeof plain !== 'string') return false;

  if (parsed.scheme === 'sha256') {
    return constantTimeEqual(crypto.createHash('sha256').update(plain).digest('hex'), parsed.hash);
  }

  const derived = await new Promise((resolve) => {
    crypto.scrypt(plain, parsed.salt, SCRYPT_KEYLEN, (err, key) => resolve(err ? null : key));
  });
  return derived ? constantTimeEqual(derived.toString('hex'), parsed.hash) : false;
}

export function needsUpgrade(stored) {
  const parsed = parseStored(stored);
  return !!parsed && parsed.scheme === 'sha256';
}

export function escapeHtml(value) {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : '';
  } catch {
    return '';
  }
}
