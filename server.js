import { createCustomerHandler } from './customer.js';
import { createServer } from 'node:http';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const directory = process.env.DATA_DIR || './data';
mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(join(directory, 'brisha.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL, image TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'Recibido', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS staff (
    username TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin', 'seller')),
    salt TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS staff_sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL, username TEXT NOT NULL);
`);

const categories = ['Boxes', 'Maquillaje', 'Cuidado personal', 'Accesorios'];
const statuses = ['Recibido', 'En preparación', 'Enviado', 'Entregado'];
const password = process.env.ADMIN_PASSWORD;
const bossEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
if (password && password.length < 12) throw new Error('ADMIN_PASSWORD debe tener al menos 12 caracteres.');
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const products = () => db.prepare('SELECT * FROM products ORDER BY id DESC').all();
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const integer = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const secure = process.env.SECURE_COOKIES === '1' ? '; Secure' : '';
const sessionCookie = (token, age) => `brisha=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
const attempts = new Map();
const boss = { username: 'jefe', name: 'Jefe', role: 'boss' };
const deriveSecret = (value, salt) => scryptSync(value, salt, 64).toString('hex');
const matches = (left, right) => timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));

async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail('Formato inválido.', 415);
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 30000) fail('Solicitud demasiado grande.', 413);
  }
  try { return JSON.parse(raw) ?? {}; } catch { fail('Solicitud inválida.'); }
}

function createOrder(input) {
  const name = clean(input.name, 80);
  const contact = clean(input.contact, 30);
  if (!name || !/^\+?[\d -]{7,24}$/.test(contact)) fail('Completa tu nombre y un teléfono válido.');
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 50) fail('Revisa tu carrito.');
  const quantities = new Map();
  for (const item of input.items) {
    if (!integer(item?.id, Number.MAX_SAFE_INTEGER) || !integer(item?.quantity, 99) || !item.quantity) fail('Cantidad inválida.');
    quantities.set(item.id, (quantities.get(item.id) || 0) + item.quantity);
  }
  const id = randomBytes(8).toString('hex').toUpperCase();
  const items = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [productId, quantity] of quantities) {
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product || quantity > product.stock || quantity > 99) fail(`Revisa el stock de ${product?.name || 'un producto del carrito'}.`, 409);
      db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(quantity, productId);
      items.push({ name: product.name, price: product.price, quantity });
    }
    const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    db.prepare('INSERT INTO orders(id, name, contact, items, total) VALUES (?, ?, ?, ?, ?)').run(id, name, contact, JSON.stringify(items), total);
    db.exec('COMMIT');
    return { id, total };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const handleCustomer = createCustomerHandler(db, body, fail);
const files = new Map([['/password-visibility.js', ['password-visibility.js', 'text/javascript']],['/cuenta', ['account.html', 'text/html']], ['/account.js', ['account.js', 'text/javascript']], ['/', ['index.html', 'text/html']], ['/admin', ['admin.html', 'text/html']], ['/styles.css', ['styles.css', 'text/css']], ['/shop.js', ['shop.js', 'text/javascript']], ['/admin.js', ['admin.js', 'text/javascript']], ['/hero.webp', ['hero.webp', 'image/webp']], ['/logo.webp', ['logo.webp', 'image/webp']], ['/assistant.js', ['assistant.js', 'text/javascript']]]);
createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https:; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const json = (data, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const { method } = req;
    if (method === 'GET' && files.has(path)) {
      const [file, type] = files.get(path);
      let data;
      try { data = readFileSync(new URL(`./public/${file}`, import.meta.url)); } catch (error) { if (error.code === 'ENOENT') fail('Página no encontrada.', 404); throw error; }
      res.writeHead(200, { 'Content-Type': type.startsWith('text/') ? `${type}; charset=utf-8` : type });
      return res.end(data);
    }
    if (path.startsWith('/api/customer/')) return await handleCustomer(path, req, res, json);
    if (method === 'GET' && path === '/api/products') return json(products());
    if (method === 'POST' && path === '/api/orders') return json(createOrder(await body(req)), 201);
    if (method === 'POST' && path === '/api/admin/login') {
      const input = await body(req);
      const now = Date.now();
      for (const [address, attempt] of attempts) if (attempt.until <= now) attempts.delete(address);
      const address = req.socket.remoteAddress;
      const attempt = attempts.get(address) || { count: 0, until: now + 600000 };
      if (attempt.count >= 10) fail('Demasiados intentos. Intenta más tarde.', 429);
      const identifier = clean(input.username, 254).toLowerCase();
      const isBoss = bossEmail ? identifier === bossEmail : !identifier || identifier === 'jefe';
      const username = isBoss ? 'jefe' : identifier;
      const supplied = typeof input.password === 'string' && input.password.length <= 128 ? input.password : '';
      const staff = db.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').get(username);
      if (isBoss && !password) fail('Configura ADMIN_PASSWORD para activar el acceso del jefe.', 503);
      const valid = isBoss
        ? matches(hash(supplied), hash(password))
        : matches(deriveSecret(supplied, staff?.salt || 'unused-account'), staff?.secret || '0'.repeat(128)) && !!staff;
      if (!valid) {
        attempt.count++;
        attempts.set(address, attempt);
        fail('Contraseña incorrecta.', 401);
      }
      attempts.delete(address);
      const token = randomBytes(32).toString('hex');
      db.prepare('DELETE FROM staff_sessions WHERE expires <= ?').run(now);
      db.prepare('INSERT INTO staff_sessions VALUES (?, ?, ?)').run(hash(token), now + 28800000, username);
      res.setHeader('Set-Cookie', sessionCookie(token, 28800));
      return json({ ok: true });
    }
    if (path.startsWith('/api/admin/')) {
      const token = req.headers.cookie?.match(/(?:^|;\s*)brisha=([a-f0-9]{64})(?:;|$)/)?.[1];
      const session = token && db.prepare('SELECT username FROM staff_sessions WHERE token = ? AND expires > ?').get(hash(token), Date.now());
      const user = session?.username === 'jefe'
        ? password && boss
        : session && db.prepare('SELECT username, name, role FROM staff WHERE username = ? AND active = 1').get(session.username);
      if (!user) fail('Inicia sesión.', 401);
      if (method === 'GET' && path === '/api/admin/me') return json(user);
      if (path === '/api/admin/staff' || path.startsWith('/api/admin/staff/')) {
        if (user.role !== 'boss') fail('Solo el jefe puede gestionar el personal.', 403);
        if (method === 'GET' && path === '/api/admin/staff') {
          return json(db.prepare('SELECT username, name, role, active FROM staff ORDER BY name, username').all());
        }
        if (method === 'POST' && path === '/api/admin/staff') {
          const input = await body(req);
          const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
          const name = clean(input.name, 80);
          const { role, password: staffPassword } = input;
          if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(username) || username === 'jefe' || !name || !['admin', 'seller'].includes(role)) {
            fail('Revisa el nombre, el usuario y el rol.');
          }
          if (typeof staffPassword !== 'string' || staffPassword.trim().length < 12 || staffPassword.length > 128) {
            fail('La contraseña debe tener entre 12 y 128 caracteres.');
          }
          const salt = randomBytes(16).toString('hex');
          const created = db.prepare('INSERT OR IGNORE INTO staff(username, name, role, salt, secret) VALUES (?, ?, ?, ?, ?)')
            .run(username, name, role, salt, deriveSecret(staffPassword, salt));
          if (!created.changes) fail('Ese usuario ya existe.', 409);
          return json({ ok: true }, 201);
        }
        const staffPath = path.match(/^\/api\/admin\/staff\/([a-z0-9._-]+)$/);
        if (method === 'PATCH' && staffPath) {
          const { active } = await body(req);
          if (typeof active !== 'boolean') fail('Selecciona un estado válido.');
          const username = staffPath[1];
          db.exec('BEGIN IMMEDIATE');
          try {
            if (!db.prepare('UPDATE staff SET active = ? WHERE username = ?').run(Number(active), username).changes) fail('Cuenta no encontrada.', 404);
            if (!active) db.prepare('DELETE FROM staff_sessions WHERE username = ?').run(username);
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
          return json({ ok: true });
        }
      }
      if (method === 'POST' && path === '/api/admin/logout') {
        db.prepare('DELETE FROM staff_sessions WHERE token = ?').run(hash(token));
        res.setHeader('Set-Cookie', sessionCookie('', 0));
        return json({ ok: true });
      }
      if (method === 'GET' && path === '/api/admin/orders') {
        return json(db.prepare('SELECT * FROM orders ORDER BY created DESC').all().map(order => ({ ...order, items: JSON.parse(order.items) })));
      }
      const order = path.match(/^\/api\/admin\/orders\/([A-F0-9]{16})$/);
      if (method === 'PATCH' && order) {
        const { status } = await body(req);
        if (!statuses.includes(status)) fail('Estado inválido.');
        if (!db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, order[1]).changes) fail('Pedido no encontrado.', 404);
        return json({ ok: true });
      }
      const product = path.match(/^\/api\/admin\/products\/(\d+)$/);
      if ((method === 'POST' && path === '/api/admin/products') || (method === 'PUT' && product)) {
        if (user.role === 'seller') fail('Tu cuenta no puede editar el inventario.', 403);
        const input = await body(req);
        const name = clean(input.name, 90);
        const description = clean(input.description, 400);
        const image = clean(input.image, 1000);
        const { category, price, stock } = input;
        if (!name || !categories.includes(category) || !integer(price, 1000000) || !price || !integer(stock, 100000)) fail('Revisa el nombre, categoría, precio y stock.');
        if (image && !URL.canParse(image)) fail('Ingresa una URL válida para la foto.');
        if (image && new URL(image).protocol !== 'https:') fail('La foto debe usar HTTPS.');
        const fields = [name, category, description, price, stock, image];
        if (product) {
          if (!db.prepare('UPDATE products SET name=?, category=?, description=?, price=?, stock=?, image=? WHERE id=?').run(...fields, Number(product[1])).changes) fail('Producto no encontrado.', 404);
        } else db.prepare('INSERT INTO products(name, category, description, price, stock, image) VALUES (?, ?, ?, ?, ?, ?)').run(...fields);
        return json({ ok: true });
      }
    }
    fail('Página no encontrada.', 404);
  } catch (error) {
    if (!error.status) console.error(error);
    json({ error: error.status ? error.message : 'Ocurrió un error en el servidor.' }, error.status || 500);
  }
}).listen(Number(process.env.PORT || 3000), () => console.log('Brisha Glam está lista.'));
