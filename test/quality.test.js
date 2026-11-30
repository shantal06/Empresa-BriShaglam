import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';

const password = 'test-password-2026';
let server;
let directory;
let base;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'brisha-quality-'));
  server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: '0', DATA_DIR: directory, ADMIN_EMAIL: 'jefa@example.test',
      ADMIN_PASSWORD: password, SECURE_COOKIES: '0', POWER_BI_EMBED_URL: '',
      YAPE_NUMBER: '999999999', BCP_ACCOUNT: '12345678901234', BCP_CCI: '12345678901234567890', YAPE_QR_PATH: '' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const lines = createInterface({ input: server.stdout });
  try {
    const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(5000) });
    base = line.match(/http:\/\/localhost:\d+/)?.[0];
    assert.ok(base, line);
  } finally {
    lines.close();
  }
});

after(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function request(path, expected, { data, method = data === undefined ? 'GET' : 'POST', cookie } = {}) {
  const headers = {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(base + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data)
  });
  assert.equal(response.status, expected, path + ' ' + await response.clone().text());
  return response;
}

const session = response => response.headers.get('set-cookie').split(';')[0];
const staffLogin = async username => session(await request('/api/admin/login', 200, { data: { username, password } }));
const bossLogin = () => staffLogin('jefa@example.test');

test('tienda, cuenta y panel responden y rechazan datos o accesos inválidos', async () => {
  for (const path of ['/', '/cuenta', '/admin']) await request(path, 200);
  await request('/api/admin/customers', 401);
  await request('/api/admin/login', 400, { data: [] });
  await request('/api/orders', 400, { data: null });
  await request('/api/admin/login', 401, { data: { password } });
  assert.deepEqual(await (await request('/api/products', 200)).json(), []);
});

test('permisos de jefatura, correo del personal y artículos ocultos', async () => {
  const boss = await bossLogin();
  await request('/api/admin/staff', 201, { cookie: boss, data: {
    username: 'equipo+ventas@example.test', name: 'Equipo', role: 'seller', password
  } });
  const seller = await staffLogin('equipo+ventas@example.test');
  for (const path of ['/api/admin/sales.csv', '/api/admin/customers', '/api/admin/power-bi']) {
    await request(path, 403, { cookie: seller });
  }
  await request('/api/admin/products', 200, { cookie: boss, data: {
    name: 'Fragancia', category: 'Perfumes', price: 2500, stock: 1
  } });
  const [product] = await (await request('/api/products', 200)).json();
  const path = '/api/admin/products/' + product.id;
  await request(path, 403, { cookie: seller, method: 'PATCH', data: { published: false } });
  await request(path, 200, { cookie: boss, method: 'PATCH', data: { published: false } });
  assert.deepEqual(await (await request('/api/products', 200)).json(), []);
});

test('pedido concurrente conserva stock y restringe el historial al titular', async () => {
  const boss = await bossLogin();
  await request('/api/admin/products', 200, { cookie: boss, data: {
    name: 'Box de prueba', category: 'Boxes', price: 5000, stock: 1
  } });
  const [product] = await (await request('/api/products', 200)).json();
  const register = async digit => session(await request('/api/customer/register', 201, { data: {
    name: 'Clienta', email: digit + '@example.test', phone: '98765432' + digit, password
  } }));
  const owner = await register(1);
  const other = await register(2);
  const input = { name: 'Clienta', contact: '987654321', payment_method: 'yape', items: [{ id: product.id, quantity: 1 }] };
  assert.deepEqual(Object.keys(await (await request('/api/payment-methods', 200)).json()), ['yape', 'bcp']);
  await request('/api/orders', 400, { cookie: owner, data: { ...input, payment_method: 'plin' } });
  const responses = await Promise.all(Array.from({ length: 2 }, () => fetch(base + '/api/orders', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: owner }, body: JSON.stringify(input)
  })));
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
  const orders = await (await request('/api/customer/orders', 200, { cookie: owner })).json();
  assert.equal(orders.length, 1);
  assert.equal(orders[0].payment_method, 'yape');
  assert.equal(orders[0].payment_confirmed, 0);
  const paymentPath = '/api/admin/orders/' + orders[0].id + '/payment';
  await request(paymentPath, 401, { cookie: owner, method: 'PATCH', data: { confirmed: true } });
  const proofPath = '/api/customer/orders/' + orders[0].id + '/receipt';
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1sAAAAASUVORK5CYII=', 'base64');
  const upload = cookie => fetch(base + proofPath, {
    method: 'PUT', headers: { 'Content-Type': 'image/png', Cookie: cookie }, body: image
  });
  assert.equal((await upload(other)).status, 404);
  assert.equal((await upload(owner)).status, 200);
  const adminProof = '/api/admin/orders/' + orders[0].id + '/receipt';
  await request(adminProof, 401, { cookie: owner });
  const proof = await request(adminProof, 200, { cookie: boss });
  assert.deepEqual(Buffer.from(await proof.arrayBuffer()), image);
  const [review] = await (await request('/api/admin/orders', 200, { cookie: boss })).json();
  await request(paymentPath, 409, { cookie: boss, method: 'PATCH', data: { confirmed: true } });
  await request(paymentPath, 200, { cookie: boss, method: 'PATCH', data: { confirmed: true, receiptRevision: review.receipt_revision } });
  assert.equal((await upload(owner)).status, 409);
  const [paid] = await (await request('/api/customer/orders', 200, { cookie: owner })).json();
  assert.equal(paid.payment_confirmed, 1);
  assert.deepEqual(await (await request('/api/customer/orders', 200, { cookie: other })).json(), []);
  assert.equal((await (await request('/api/products', 200)).json())[0].stock, 0);
});


test('editar tienda valida permisos y publica el orden y contenido guardados', async () => {
  const boss = await bossLogin();
  await request('/api/admin/staff', 201, { cookie: boss, data: {
    username: 'admin-edit', name: 'Edición', role: 'admin', password
  } });
  const admin = await staffLogin('admin-edit');
  const seller = await staffLogin('equipo+ventas@example.test');
  const path = '/api/admin/storefront';
  const current = await (await request('/api/storefront', 200)).json();
  const settings = { ...current, title: 'Nueva portada', layout: 'left',
    video: 'https://example.test/video.mp4', promoEnabled: true, promoTitle: 'Promoción',
    promoImage: 'https://example.test/flyer.png', order: ['collections', 'hero', 'catalog', 'shipping'] };
  for (const [cookie, expected] of [[undefined, 401], [seller, 403]]) {
    await request(path, expected, { method: 'PUT', data: settings, cookie });
  }
  await request(path, 400, { method: 'PUT', data: { ...settings, image: 'http://example.test/photo.png' }, cookie: admin });
  await request(path, 400, { method: 'PUT', data: { ...settings, order: ['hero', 'hero', 'catalog', 'shipping'] }, cookie: admin });
  await request(path, 200, { method: 'PUT', data: settings, cookie: admin });
  assert.deepEqual(await (await request('/api/storefront', 200)).json(), settings);
  await request(path, 400, { method: 'PUT', data: { ...settings, promoTitle: '' }, cookie: admin });
  await request(path, 200, { method: 'PUT', data: { ...settings, promoEnabled: false }, cookie: admin });
  assert.equal((await (await request('/api/storefront', 200)).json()).promoEnabled, false);
  assert.match((await request('/', 200)).headers.get('content-security-policy'), /media-src https:/);
  await request('/storefront.js', 200);
});

test('jefatura registra y corrige inversiones, ventas no puede consultarlas', async () => {
  const boss = await bossLogin();
  const seller = await staffLogin('equipo+ventas@example.test');
  const path = '/api/admin/investments';
  const record = { description: 'Material de empaque', category: 'Empaque', total: 4990, date: '2020-02-29' };
  await request(path, 403, { cookie: seller });
  await request(path, 403, { cookie: seller, data: record });
  await request(path, 400, { cookie: boss, data: { ...record, date: '2020-02-30' } });
  await request(path, 201, { cookie: boss, data: record });
  const [saved] = await (await request(path, 200, { cookie: boss })).json();
  assert.equal(saved.spent_on, record.date);
  assert.equal(saved.total, record.total);
  await request(path + '/' + saved.id, 200, { cookie: boss, method: 'PUT', data: { ...record, total: 5990 } });
  const [updated] = await (await request(path, 200, { cookie: boss })).json();
  assert.equal(updated.total, 5990);
});
