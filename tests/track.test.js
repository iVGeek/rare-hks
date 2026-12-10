import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTrackingToken, readTrackingToken } from '../utils/track.js';

process.env.SESSION_SECRET = 'unit-test-track-secret';

test('creates and verifies a tracking token', () => {
  const token = makeTrackingToken('ORD-ABC-123');
  assert.equal(typeof token, 'string');
  assert.equal(readTrackingToken(token), 'ORD-ABC-123');
});

test('rejects tampered or malformed tokens', () => {
  const token = makeTrackingToken('ORD-ABC-123');
  assert.equal(readTrackingToken(token + 'x'), null);
  assert.equal(readTrackingToken('garbage'), null);
  assert.equal(readTrackingToken(''), null);
  assert.equal(readTrackingToken(null), null);
});

test('token is bound to order id', () => {
  const token = makeTrackingToken('ORD-ONE');
  const [idPart] = token.split('.');
  const forged = Buffer.from('ORD-TWO', 'utf8').toString('base64url') + '.' + token.split('.')[1];
  assert.equal(readTrackingToken(forged), null);
  // sanity: original id part decodes
  assert.equal(Buffer.from(idPart, 'base64url').toString('utf8'), 'ORD-ONE');
});
