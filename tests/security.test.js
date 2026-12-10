import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { hashPassword, verifyPassword, needsUpgrade, escapeHtml, safeUrl } from '../utils/security.js';

test('hashPassword returns scrypt:<saltHex>:<hashHex> with a random salt', async () => {
  const first = await hashPassword('secret123');
  const second = await hashPassword('secret123');

  assert.equal(typeof first, 'string');
  assert.notEqual(first, second, 'hashing the same input twice must produce different output');

  const parts = first.split(':');
  assert.equal(parts.length, 3);
  assert.equal(parts[0], 'scrypt');
  assert.match(parts[1], /^[0-9a-f]+$/i, 'salt must be hex');
  assert.match(parts[2], /^[0-9a-f]+$/i, 'hash must be hex');
});

test('verifyPassword checks scrypt hashes', async () => {
  const stored = await hashPassword('correct horse');

  assert.equal(await verifyPassword('correct horse', stored), true);
  assert.equal(await verifyPassword('wrong horse', stored), false);
});

test('verifyPassword still accepts legacy 64-hex SHA-256 hashes', async () => {
  const legacy = createHash('sha256').update('legacy-pass').digest('hex');
  assert.equal(legacy.length, 64);

  assert.equal(await verifyPassword('legacy-pass', legacy), true);
  assert.equal(await verifyPassword('other-pass', legacy), false);
});

test('verifyPassword returns false (does not throw) for malformed stored values', async () => {
  assert.equal(await verifyPassword('anything', ''), false);
  assert.equal(await verifyPassword('anything', 'garbage'), false);
});

test('needsUpgrade distinguishes legacy SHA-256 from scrypt', async () => {
  const legacy = createHash('sha256').update('legacy-pass').digest('hex');
  const modern = await hashPassword('modern-pass');

  assert.equal(needsUpgrade(legacy), true);
  assert.equal(needsUpgrade(modern), false);
});

test('escapeHtml escapes all five dangerous characters', () => {
  const out = escapeHtml(`<script>alert("x") & 'y'</script>`);

  assert.equal(out.includes('<'), false);
  assert.equal(out.includes('>'), false);
  assert.equal(out.includes('"'), false);
  assert.equal(out.includes("'"), false);
  assert.match(out, /&amp;/);
  assert.match(out, /&lt;/);
  assert.match(out, /&gt;/);
  assert.match(out, /&quot;/);
  assert.match(out, /&#(?:39|x27);/i, 'apostrophe must be escaped as a numeric entity');
});

test('escapeHtml handles null/undefined and plain text', () => {
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(''), '');
  assert.equal(escapeHtml('A & B'), 'A &amp; B');
  assert.equal(escapeHtml('Just text 123'), 'Just text 123');
});

test('safeUrl returns valid http(s) URLs unchanged', () => {
  const urls = [
    'https://example.com',
    'http://localhost:3000/path?q=1',
    'https://sub.example.co.ke/a/b#fragment',
  ];

  for (const url of urls) {
    assert.equal(safeUrl(url), url);
  }
});

test('safeUrl rejects non-http(s), relative and malformed values', () => {
  const bad = [
    'javascript:alert(1)',
    'data:text/html;base64,AA==',
    'ftp://example.com/file.png',
    '//example.com/image.png',
    'example.com/image.png',
    'http://',
    '',
    null,
    undefined,
  ];

  for (const value of bad) {
    assert.equal(safeUrl(value), '');
  }
});
