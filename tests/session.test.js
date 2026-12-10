import test from 'node:test';
import assert from 'node:assert/strict';
import { issueSession, verifySession } from '../utils/session.js';

process.env.SESSION_SECRET = 'unit-test-session-secret';

const admin = {
  id: 'master',
  username: 'master',
  role: 'superadmin',
  password_hash: 'scrypt:deadbeef:cafebabe',
};

test('issued session token verifies and carries admin identity', () => {
  const token = issueSession(admin);
  assert.equal(typeof token, 'string');
  const session = verifySession(token, admin);
  assert.deepEqual(session, { id: 'master', username: 'master', role: 'superadmin' });
});

test('tokens have two base64url segments and a signature', () => {
  const parts = issueSession(admin).split('.');
  assert.equal(parts.length, 2);
  assert.match(parts[0], /^[A-Za-z0-9_-]+$/);
  assert.match(parts[1], /^[A-Za-z0-9_-]+$/);
});

test('tampered or malformed tokens are rejected', () => {
  const token = issueSession(admin);
  const [body, signature] = token.split('.');
  assert.equal(verifySession(body.slice(0, -2) + 'xx.' + signature, admin), null);
  assert.equal(verifySession(token + 'tampered', admin), null);
  assert.equal(verifySession('garbage', admin), null);
  assert.equal(verifySession(undefined, admin), null);
});

test('tokens are bound to the admin password hash', () => {
  const token = issueSession(admin);
  const changed = { ...admin, password_hash: 'scrypt:deadbeef:newpasswordhash' };
  assert.equal(verifySession(token, changed), null);
});

test('tokens cannot be used by a different admin account', () => {
  const token = issueSession(admin);
  const other = { ...admin, id: 'another-id' };
  assert.equal(verifySession(token, other), null);
});
