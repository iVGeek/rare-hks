import test from 'node:test';
import assert from 'node:assert/strict';
import { generateResetCode, isValidResetCode } from '../utils/resetCode.js';

process.env.SESSION_SECRET = 'unit-test-reset-secret';

const email = 'admin@example.com';
const admin = { id: 'master', username: 'master', password_hash: 'scrypt:salt:hash' };

test('generates a six-digit code', () => {
  const code = generateResetCode(email, admin);
  assert.match(code, /^\d{6}$/);
});

test('the same admin/getting another code within the window yields the same code', () => {
  assert.equal(generateResetCode(email, admin), generateResetCode(email, admin));
});

test('a freshly generated code validates', () => {
  const code = generateResetCode(email, admin);
  assert.equal(isValidResetCode(email, admin, code), true);
});

test('wrong codes, emails and admins are rejected', () => {
  const code = generateResetCode(email, admin);
  const wrongCode = code === '000000' ? '000001' : '000000';
  assert.equal(isValidResetCode(email, admin, wrongCode), false);
  assert.equal(isValidResetCode('other@example.com', admin, code), false);
  assert.equal(isValidResetCode(email, { ...admin, id: 'other' }, code), false);
  assert.equal(isValidResetCode(email, admin, '12345'), false);
});

test('a password change invalidates existing codes', () => {
  const code = generateResetCode(email, admin);
  const changed = { ...admin, password_hash: 'scrypt:salt:newhash' };
  assert.equal(isValidResetCode(email, changed, code), false);
});

test('returns null without a configured secret', () => {
  const previous = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  // No admin password variables are set in the test environment either.
  assert.equal(generateResetCode(email, admin), null);
  process.env.SESSION_SECRET = previous;
});
