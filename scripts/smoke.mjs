import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const port = 3199;
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), ADMIN_PASSWORD: 'smokepass123', ADMIN_EMAIL: 'admin@example.com', SESSION_SECRET: 'smoke-secret' };
const server = spawn(process.execPath, ['server.js'], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] });

let out = '';
server.stdout.on('data', (d) => { out += d.toString(); });
server.stderr.on('data', (d) => { out += d.toString(); });

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error('Server did not become healthy:\n' + out);
}

async function expect(name, res, ok) {
  if (!ok) throw new Error(`${name} failed: ${res.status} ${await res.text()}`);
  console.log(`ok - ${name}`);
}

try {
  await waitForHealth();
  const health = await fetch(`${base}/api/health`);
  expect('health', health, health.status === 200);

  const products = await fetch(`${base}/api/products`);
  const productsJson = await products.json();
  expect('products', products, products.status === 200 && Array.isArray(productsJson));

  const admin = await fetch(`${base}/admin`);
  expect('admin page', admin, admin.status === 200);

  const login = await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'master', password: 'smokepass123' }) });
  const loginJson = await login.json();
  expect('admin login', login, login.status === 200 && loginJson.status === true && loginJson.token);

  const orders = await fetch(`${base}/api/orders`, { headers: { 'x-admin-token': loginJson.token } });
  expect('admin orders', orders, orders.status === 200);

  const bad = await fetch(`${base}/api/create-order`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  expect('create-order validation', bad, bad.status === 400);

  console.log('Smoke test passed.');
} finally {
  server.kill();
}
