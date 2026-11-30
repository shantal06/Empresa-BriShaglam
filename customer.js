import { requestAddress } from './request-address.js';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
const secret = (password, salt) => scryptSync(password, salt, 64).toString('hex');
const random = () => randomBytes(32).toString('hex');
const accountEmail = input => typeof input === 'string' ? input.trim().toLowerCase() : '';
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
function accountPhone(input) {
  const value = typeof input === 'string' && input.length <= 32 ? input.replace(/[\s()-]/g, '') : '';
  const match = value.match(/^(?:\+?51)?(9[0-9]{8})$/);
  return match ? '+51' + match[1] : null;
}
const sessionAge = 86400;

function sessionToken(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)brisha_customer=([a-f0-9]{64})(?:;|$)/)?.[1];
}

export async function customerSession(db, req) {
  const token = sessionToken(req);
  return token && await db.prepare(`
    SELECT customers.id, customers.name, customers.email, customers.phone
    FROM customers JOIN customer_sessions ON customers.id = customer_sessions.customer_id
    WHERE token = ? AND expires > ?
  `).get(hash(token), Date.now());
}

export function createCustomerHandler(db, body, fail) {
  if (!db.isPostgres) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
        salt TEXT NOT NULL, secret TEXT NOT NULL, recovery TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS customer_sessions (
        token TEXT PRIMARY KEY, customer_id INTEGER NOT NULL, expires INTEGER NOT NULL
      );
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!db.prepare('PRAGMA table_info(customers)').all().some(column => column.name === 'phone')) {
        db.exec('ALTER TABLE customers ADD COLUMN phone TEXT');
      }
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS customers_phone_unique ON customers(phone)');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const attempts = new Map();
  const byEmail = db.prepare('SELECT * FROM customers WHERE email = ?');
  const byPhone = db.prepare('SELECT * FROM customers WHERE phone = ?');
  const secure = (process.env.VERCEL || process.env.SECURE_COOKIES === '1') ? '; Secure' : '';
  function cookie(res, value, age) {
    res.setHeader('Set-Cookie', `brisha_customer=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`);
  }
  async function startSession(res, req, id, now) {
    const oldToken = sessionToken(req);
    if (oldToken) await db.prepare('DELETE FROM customer_sessions WHERE token = ?').run(hash(oldToken));
    const token = random();
    await db.prepare('DELETE FROM customer_sessions WHERE expires <= ?').run(now);
    await db.prepare('INSERT INTO customer_sessions VALUES (?, ?, ?)').run(hash(token), id, now + sessionAge * 1000);
    cookie(res, token, sessionAge);
  }

  return async function handleCustomer(path, req, res, json) {
    const now = Date.now();
    const token = sessionToken(req);
    if (path === '/api/customer/me' && ['GET', 'PATCH'].includes(req.method)) {
      const user = await customerSession(db, req);
      if (!user) fail('Inicia sesión.', 401);
      if (req.method === 'PATCH') {
        const input = await body(req);
        const phone = accountPhone(input.phone);
        if (!phone) fail('Ingresa un celular peruano válido de 9 dígitos.');
        const saved = await db.prepare('UPDATE customers SET phone = ? WHERE id = ? AND phone IS NULL AND NOT EXISTS (SELECT 1 FROM customers WHERE phone = ?)').run(phone, user.id, phone);
        if (!saved.changes) fail('No se pudo guardar ese celular.', 409);
        user.phone = phone;
      }
      return json({ name: user.name, email: user.email, phone: user.phone });
    }
    if (req.method === 'GET' && path === '/api/customer/orders') {
      const user = await customerSession(db, req);
      if (!user) fail('Inicia sesión.', 401);
      return json(await db.prepare('SELECT id, total, status, created, payment_method, payment_confirmed, EXISTS (SELECT 1 FROM payment_receipts WHERE order_id = orders.id) AS receipt_uploaded FROM orders WHERE customer_id = ? ORDER BY created DESC').all(user.id));
    }
    if (req.method === 'POST' && path === '/api/customer/logout') {
      if (token) await db.prepare('DELETE FROM customer_sessions WHERE token = ?').run(hash(token));
      cookie(res, '', 0);
      return json({ ok: true });
    }
    if (req.method !== 'POST' || !['register', 'login', 'recover'].some(action => path === '/api/customer/' + action)) {
      fail('Página no encontrada.', 404);
    }

    for (const [ip, attempt] of attempts) if (attempt.until <= now) attempts.delete(ip);
    const ip = requestAddress(req);
    const attempt = attempts.get(ip) || { count: 0, until: now + 600000 };
    if (attempt.count >= 15) fail('Demasiados intentos. Intenta más tarde.', 429);
    attempt.count++;
    attempts.set(ip, attempt);

    const input = await body(req);
    const email = accountEmail(input.email);
    const password = typeof input.password === 'string' ? input.password : '';
    if (password.length < 12 || password.length > 128) {
      fail('Usa una contraseña de 12 a 128 caracteres.');
    }

    if (path.endsWith('/register')) {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name || name.length > 80) fail('Ingresa tu nombre.');
      const phone = accountPhone(input.phone);
      if (!validEmail(email) || !phone) fail('Ingresa un correo válido y un celular peruano de 9 dígitos.');
      const salt = randomBytes(16).toString('hex');
      const code = random();
      const result = await db.prepare('INSERT INTO customers(name,email,phone,salt,secret,recovery) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id')
        .get(name, email, phone, salt, secret(password, salt), hash(code));
      if (!result) fail('No se pudo crear la cuenta. Revisa los datos o recupera el acceso.', 409);
      await startSession(res, req, result.id, now);
      return json({ recoveryCode: code }, 201);
    }

    const identifier = input.identifier ?? input.email;
    const identifierEmail = accountEmail(identifier);
    const identifierPhone = accountPhone(identifier);
    if (!validEmail(identifierEmail) && !identifierPhone) fail('Ingresa tu correo o celular.');
    const user = identifierPhone ? await byPhone.get(identifierPhone) : await byEmail.get(identifierEmail);
    if (path.endsWith('/login')) {
      const calculated = secret(password, user?.salt || 'customer-fallback');
      if (!timingSafeEqual(Buffer.from(calculated, 'hex'), Buffer.from(user?.secret || '0'.repeat(128), 'hex')) || !user) {
        fail('Datos de acceso incorrectos.', 401);
      }
      await startSession(res, req, user.id, now);
      return json({ ok: true });
    }

    const suppliedCode = typeof input.code === 'string' ? input.code.trim().toLowerCase() : '';
    if (!/^[0-9a-f]{64}$/.test(suppliedCode)) fail('Revisa tu código de recuperación.');
    const code = random();
    const salt = randomBytes(16).toString('hex');
    const previous = hash(suppliedCode);
    if (!user || !timingSafeEqual(Buffer.from(previous, 'hex'), Buffer.from(user.recovery, 'hex'))) {
      fail('Datos de recuperación incorrectos.', 401);
    }
    const newSecret = secret(password, salt);
    await db.transaction(async () => {
      const changed = await db.prepare('UPDATE customers SET salt=?,secret=?,recovery=? WHERE id=? AND recovery=?')
        .run(salt, newSecret, hash(code), user.id, previous);
      if (!changed.changes) fail('Datos de recuperación incorrectos.', 401);
      await db.prepare('DELETE FROM customer_sessions WHERE customer_id = ?').run(user.id);
    });
    await startSession(res, req, user.id, now);
    return json({ recoveryCode: code });
  };
}
