import crypto from 'crypto';

/* Paystack signs the raw webhook body with HMAC-SHA512. Verify before parsing
   or trusting any event fields. */

export function isValidWebhookSignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || !secret || typeof signature !== 'string') return false;
  if (!/^[a-f0-9]{128}$/i.test(signature)) return false;

  const expected = Buffer.from(crypto.createHmac('sha512', secret).update(rawBody).digest('hex'));
  const actual = Buffer.from(signature);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
