import { requestAddress } from './request-address.js';
import { createServicePlatform } from './service-platform.js';
import { postgresDatabase, sqliteDatabase } from './database.js';
import { createCustomerHandler, customerSession } from './customer.js';
import { createServer } from 'node:http';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = process.env.DATA_DIR || './data';
if (process.env.VERCEL && !process.env.DATABASE_URL) throw new Error('Configura DATABASE_URL en Vercel.');
const db = process.env.DATABASE_URL ? await openPostgres() : openSqlite();

async function openPostgres() {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(20, Number);
  pg.types.setTypeParser(1082, value => value);
  pg.types.setTypeParser(1114, value => value);
  return postgresDatabase(new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 }));
}

function openSqlite() {
  mkdirSync(directory, { recursive: true });
  const db = sqliteDatabase(new DatabaseSync(join(directory, 'brisha.sqlite')));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL, image TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'Recibido', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS staff (
      username TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin', 'seller', 'delivery')),
      salt TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS shop_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS investments (
      id INTEGER PRIMARY KEY, description TEXT NOT NULL, category TEXT NOT NULL,
      total INTEGER NOT NULL CHECK(total > 0), spent_on TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS channel_sales (
      id INTEGER PRIMARY KEY, channel TEXT NOT NULL CHECK(channel IN ('TikTok','WhatsApp','Instagram')),
      total INTEGER NOT NULL CHECK(total > 0), sold_on TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS payment_receipts (
      order_id TEXT PRIMARY KEY, mime TEXT NOT NULL, image BLOB NOT NULL, revision TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS staff_sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL, username TEXT NOT NULL);
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    const productColumns = db.prepare('PRAGMA table_info(products)').all();
    if (!productColumns.some(column => column.name === 'brand')) db.exec("ALTER TABLE products ADD COLUMN brand TEXT NOT NULL DEFAULT ''");
    if (!productColumns.some(column => column.name === 'model')) db.exec("ALTER TABLE products ADD COLUMN model TEXT NOT NULL DEFAULT ''");
    if (!productColumns.some(column => column.name === 'published')) db.exec('ALTER TABLE products ADD COLUMN published INTEGER NOT NULL DEFAULT 1');
    const orderColumns = db.prepare('PRAGMA table_info(orders)').all();
    if (!orderColumns.some(column => column.name === 'customer_id')) db.exec('ALTER TABLE orders ADD COLUMN customer_id INTEGER');
    if (!orderColumns.some(column => column.name === 'delivered_at')) db.exec('ALTER TABLE orders ADD COLUMN delivered_at TEXT');
    if (!orderColumns.some(column => column.name === 'payment_method')) db.exec('ALTER TABLE orders ADD COLUMN payment_method TEXT');
    if (!orderColumns.some(column => column.name === 'payment_confirmed')) db.exec('ALTER TABLE orders ADD COLUMN payment_confirmed INTEGER NOT NULL DEFAULT 0');
    db.exec('CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id, created)');
    const staffSchema = db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'staff'").get().sql;
    if (!staffSchema.includes("'delivery'")) {
      db.exec(`
        CREATE TABLE updated_staff (
          username TEXT PRIMARY KEY, name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'seller', 'delivery')),
          salt TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
        );
        INSERT INTO updated_staff SELECT username, name, role, salt, secret, active FROM staff;
        DROP TABLE staff;
        ALTER TABLE updated_staff RENAME TO staff;
      `);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return db;
}

const categories = ['Boxes', 'Maquillaje', 'Perfumes', 'Cuidado personal', 'Accesorios'];
const statuses = ['Recibido', 'En preparación', 'Listo para envío', 'Enviado', 'Entregado'];
const password = process.env.ADMIN_PASSWORD;
const bossEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
if (password && (password.length < 12 || password.length > 128)) throw new Error('ADMIN_PASSWORD debe tener entre 12 y 128 caracteres.');
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const products = async () => await db.prepare('SELECT * FROM products WHERE published = 1 ORDER BY id DESC').all();
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const integer = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const secure = (process.env.VERCEL || process.env.SECURE_COOKIES === '1') ? '; Secure' : '';
const sessionCookie = (token, age) => `brisha=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
const attempts = new Map();
const boss = { username: 'jefe', name: 'Jefe', role: 'boss' };
const deriveSecret = (value, salt) => scryptSync(value, salt, 64).toString('hex');
const bossSessionKey = token => hash(token + ':' + password);
function validStaffIdentifier(value) {
  return /^[a-z0-9][a-z0-9._-]{2,63}$/.test(value) ||
    (value.length <= 254 && /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value));
}
const validStaffPassword = value => typeof value === 'string' && value.trim().length >= 12 && value.length <= 128;
const matches = (left, right) => timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));

async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail('Formato inválido.', 415);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 30000) fail('Solicitud demasiado grande.', 413);
    chunks.push(chunk);
  }
  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    fail('Solicitud inválida.');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Envía un objeto JSON.');
  return input;
}

const yape = process.env.YAPE_NUMBER?.trim();
const bcpAccount = process.env.BCP_ACCOUNT?.trim();
const bcpCci = process.env.BCP_CCI?.trim();
let yapeQr;
if (process.env.YAPE_QR_PATH) {
  try {
    const image = readFileSync(process.env.YAPE_QR_PATH);
    if (image.length <= 2000000 && image.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) yapeQr = image;
    else console.warn('El QR de Yape debe ser un PNG de hasta 2 MB.');
  } catch {
    console.warn('No se pudo leer la imagen del QR de Yape.');
  }
}
const paymentMethods = {
  ...(/^9[0-9]{8}$/.test(yape ?? '') ? { yape: { label: 'Yape', number: yape, qr: yapeQr ? '/yape-qr.png' : null } } : {}),
  ...(/^[0-9]{14}$/.test(bcpAccount ?? '') && /^[0-9]{20}$/.test(bcpCci ?? '')
    ? { bcp: { label: 'Transferencia BCP', account: bcpAccount, cci: bcpCci } } : {})
};

async function createOrder(input, customerId) {
  const name = clean(input.name, 80);
  const contact = clean(input.contact, 30);
  if (!name || !/^\+?[\d -]{7,24}$/.test(contact)) fail('Completa tu nombre y un teléfono válido.');
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 50) fail('Revisa tu carrito.');
  const method = input.payment_method ?? null;
  if ((method === null && Object.keys(paymentMethods).length) ||
      (method !== null && (typeof method !== 'string' || !Object.hasOwn(paymentMethods, method)))) {
    fail('Selecciona un método de pago disponible.');
  }
  if (method && !customerId) fail('Inicia sesión para registrar el pedido y subir tu comprobante.', 401);
  const quantities = new Map();
  for (const item of input.items) {
    if (!integer(item?.id, Number.MAX_SAFE_INTEGER) || !integer(item?.quantity, 99) || !item.quantity) fail('Cantidad inválida.');
    quantities.set(item.id, (quantities.get(item.id) || 0) + item.quantity);
  }
  const id = randomBytes(8).toString('hex').toUpperCase();
  const items = [];
  return db.transaction(async () => {
    for (const [productId, quantity] of [...quantities].sort(([a], [b]) => a - b)) {
      const product = await db.prepare('SELECT * FROM products WHERE id = ? AND published = 1' + (db.isPostgres ? ' FOR UPDATE' : '')).get(productId);
      if (!product || quantity > product.stock || quantity > 99) fail(`Revisa el stock de ${product?.name || 'un producto del carrito'}.`, 409);
      await db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(quantity, productId);
      items.push({ name: product.name, price: product.price, quantity });
    }
    const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    await db.prepare('INSERT INTO orders(id, name, contact, items, total, customer_id, payment_method) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, name, contact, JSON.stringify(items), total, customerId, method);
    return { id, total };
  });
}

function powerBiEmbedUrl(value) {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  const reportId = url.searchParams.get('reportId') || '';
  if (url.origin !== 'https://app.powerbi.com' || url.pathname !== '/reportEmbed' ||
      url.username || url.password || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(reportId)) return null;
  return url.href;
}

async function salesRows() {
  const web = await db.prepare(`
    SELECT 'Web' AS channel, total, ${db.isPostgres ? "CAST(COALESCE(delivered_at, created) - INTERVAL '5 hours' AS date)" : "date(COALESCE(delivered_at, created), '-5 hours')"} AS sold_on
    FROM orders WHERE status = 'Entregado'
  `).all();
  const external = await db.prepare('SELECT channel, total, sold_on FROM channel_sales').all();
  return [...web, ...external].sort((a, b) => b.sold_on.localeCompare(a.sold_on));
}

const powerBiUrl = powerBiEmbedUrl(process.env.POWER_BI_EMBED_URL);
if (process.env.POWER_BI_EMBED_URL && !powerBiUrl) {
  console.warn('POWER_BI_EMBED_URL debe ser el enlace de inserción segura de Power BI.');
}
const contentPolicy = "default-src 'self'; img-src 'self' https:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const storefrontSections = ['hero', 'collections', 'catalog', 'shipping'];
const storefrontDefaults = {
  title: 'Un detalle que', accent: 'hace brillar.',
  description: 'Descubre el maquillaje ideal para resaltar tu belleza. Encuentra tus favoritos y boxes para regalar.',
  image: '', video: '', promoTitle: '', promoImage: '', promoVideo: '', promoEnabled: false, whatsapp: '', layout: 'right', order: storefrontSections
};
async function storefrontSettings() {
  const row = await db.prepare("SELECT value FROM shop_settings WHERE key = 'storefront'").get();
  return row ? { ...storefrontDefaults, ...JSON.parse(row.value) } : storefrontDefaults;
}
function storefrontMedia(input) {
  if (input === '' || input === undefined) return '';
  if (typeof input !== 'string' || input.length > 2048 || !URL.canParse(input)) fail('Revisa el enlace multimedia.');
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password) fail('Usa un enlace HTTPS sin credenciales.');
  return url.href;
}

const handleCustomer = createCustomerHandler(db, body, fail);
const servicePlatform = await createServicePlatform(db);
const files = new Map([['/storefront.js', ['storefront.js', 'text/javascript']],['/password-visibility.js', ['password-visibility.js', 'text/javascript']],['/cuenta', ['account.html', 'text/html']], ['/account.js', ['account.js', 'text/javascript']], ['/', ['index.html', 'text/html']], ['/admin', ['admin.html', 'text/html']], ['/styles.css', ['styles.css', 'text/css']], ['/shop.js', ['shop.js', 'text/javascript']], ['/admin.js', ['admin.js', 'text/javascript']], ['/hero.webp', ['hero.webp', 'image/webp']], ['/logo.webp', ['logo.webp', 'image/webp']], ['/assistant.js', ['assistant.js', 'text/javascript']], ['/reservar', ['reservar.html', 'text/html']], ['/empleado', ['empleado.html', 'text/html']], ['/empleado/activar', ['empleado.html', 'text/html']], ['/empleado/restablecer', ['empleado.html', 'text/html']], ['/gestion-servicios', ['gestion-servicios.html', 'text/html']], ['/home.js', ['home.js', 'text/javascript']], ['/reservar.js', ['reservar.js', 'text/javascript']], ['/empleado.js', ['empleado.js', 'text/javascript']], ['/gestion-servicios.js', ['gestion-servicios.js', 'text/javascript']], ['/reservar-page.css', ['reservar-page.css', 'text/css']], ['/empleado-page.css', ['empleado-page.css', 'text/css']], ['/gestion-servicios-page.css', ['gestion-servicios-page.css', 'text/css']]]);
export async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', contentPolicy);
  const json = (data, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const { method } = req;
    if (method === 'GET' && files.has(path)) {
      const [file, type] = files.get(path);
      if (path === '/') res.setHeader('Content-Security-Policy', contentPolicy + '; media-src https:');
      if (path === '/admin') {
        res.setHeader('Content-Security-Policy', contentPolicy + '; frame-src https://app.powerbi.com');
      }
      let data;
      try { data = readFileSync(new URL(`./public/${file}`, import.meta.url)); } catch (error) { if (error.code === 'ENOENT') fail('Página no encontrada.', 404); throw error; }
      res.writeHead(200, { 'Content-Type': type.startsWith('text/') ? `${type}; charset=utf-8` : type });
      return res.end(data);
    }
    const customerReceipt = path.match(/^\/api\/customer\/orders\/([A-F0-9]{16})\/receipt$/);
    if (customerReceipt && method === 'PUT') {
      const user = await customerSession(db, req);
      if (!user) fail('Inicia sesión.', 401);
      const orderId = customerReceipt[1];
      const order = await db.prepare('SELECT payment_confirmed FROM orders WHERE id = ? AND customer_id = ? AND payment_method IS NOT NULL').get(orderId, user.id);
      if (!order) fail('Pedido no encontrado.', 404);
      if (order.payment_confirmed) fail('El pago ya fue confirmado.', 409);
      const mime = req.headers['content-type'];
      if (!['image/png', 'image/jpeg'].includes(mime)) fail('Selecciona una imagen PNG o JPG.', 415);
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 4 * 1024 * 1024) fail('La imagen debe pesar hasta 4 MB.', 413);
        chunks.push(chunk);
      }
      const image = Buffer.concat(chunks);
      const signature = mime === 'image/png' ? '89504e470d0a1a0a' : 'ffd8ff';
      if (image.length < 16 || !image.subarray(0, signature.length / 2).equals(Buffer.from(signature, 'hex'))) fail('La imagen no es válida.', 415);
      const saved = await db.prepare(`
        INSERT INTO payment_receipts (order_id, mime, image, revision)
        SELECT id, ?, ?, ? FROM orders WHERE id = ? AND customer_id = ? AND payment_confirmed = 0
        ON CONFLICT(order_id) DO UPDATE SET mime = excluded.mime, image = excluded.image, revision = excluded.revision
      `).run(mime, image, randomBytes(16).toString('hex'), orderId, user.id);
      if (!saved.changes) fail('El pago ya fue confirmado.', 409);
      return json({ ok: true });
    }
    const serviceResponse = await servicePlatform.publicHandler(path, req, res, json);
    if (serviceResponse !== false && serviceResponse !== undefined) return serviceResponse;
    if (path.startsWith('/api/customer/')) return await handleCustomer(path, req, res, json);
    if (method === 'GET' && path === '/api/products') return json(await products());
    if (method === 'GET' && path === '/api/storefront') return json(await storefrontSettings());
    if (method === 'GET' && path === '/api/payment-methods') return json(paymentMethods);
    if (method === 'GET' && path === '/yape-qr.png' && paymentMethods.yape?.qr) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      return res.end(yapeQr);
    }
    if (method === 'POST' && path === '/api/orders') {
      const input = await body(req);
      return json(await createOrder(input, (await customerSession(db, req))?.id ?? null), 201);
    }
    if (method === 'POST' && path === '/api/admin/login') {
      const input = await body(req);
      const now = Date.now();
      for (const [address, attempt] of attempts) if (attempt.until <= now) attempts.delete(address);
      const address = requestAddress(req);
      const attempt = attempts.get(address) || { count: 0, until: now + 600000 };
      if (attempt.count >= 10) fail('Demasiados intentos. Intenta más tarde.', 429);
      const identifier = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
      const isBoss = identifier === (bossEmail || 'jefe');
      const username = isBoss ? 'jefe' : identifier;
      const supplied = typeof input.password === 'string' && input.password.length <= 128 ? input.password : '';
      const staff = await db.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').get(username);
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
      await db.prepare('DELETE FROM staff_sessions WHERE expires <= ?').run(now);
      await db.prepare('INSERT INTO staff_sessions VALUES (?, ?, ?)').run(isBoss ? bossSessionKey(token) : hash(token), now + 28800000, username);
      res.setHeader('Set-Cookie', sessionCookie(token, 28800));
      return json({ ok: true });
    }
    if (path.startsWith('/api/admin/')) {
      const token = req.headers.cookie?.match(/(?:^|;\s*)brisha=([a-f0-9]{64})(?:;|$)/)?.[1];
      const session = token && await db.prepare(`
        SELECT token, username FROM staff_sessions WHERE expires > ?
        AND ((username = 'jefe' AND token = ?) OR (username <> 'jefe' AND token = ?))
      `).get(Date.now(), password ? bossSessionKey(token) : null, hash(token));
      const user = session?.username === 'jefe'
        ? password && boss
        : session && await db.prepare('SELECT username, name, role FROM staff WHERE username = ? AND active = 1').get(session.username);
      if (!user) fail('Inicia sesión.', 401);
      const serviceAdminResponse = await servicePlatform.adminHandler(path, req, res, json, user);
      if (serviceAdminResponse !== false && serviceAdminResponse !== undefined) return serviceAdminResponse;
      if (method === 'PUT' && path === '/api/admin/storefront') {
        if (!['boss', 'admin'].includes(user.role)) fail('Tu cuenta no puede editar la tienda.', 403);
        const input = await body(req);
        const { order, layout } = input;
        const title = clean(input.title, 80);
        const accent = clean(input.accent, 80);
        const description = clean(input.description, 280);
        if (!title || !['left', 'right'].includes(layout) || !Array.isArray(order) ||
            order.length !== storefrontSections.length || new Set(order).size !== storefrontSections.length ||
            !order.every(section => storefrontSections.includes(section))) fail('Revisa el título y el orden de las secciones.');
        const settings = { title, accent, description, layout, order, image: storefrontMedia(input.image), video: storefrontMedia(input.video) };
        const whatsapp = input.whatsapp === undefined ? storefrontDefaults.whatsapp : clean(input.whatsapp, 40).replace(/[\s()+-]/g, '');
        if (whatsapp && !/^[1-9]\d{7,14}$/.test(whatsapp)) fail('Ingresa el número de WhatsApp con código de país.');
        Object.assign(settings, {
          whatsapp,
          promoTitle: clean(input.promoTitle, 100),
          promoImage: storefrontMedia(input.promoImage),
          promoVideo: storefrontMedia(input.promoVideo),
          promoEnabled: input.promoEnabled === true
        });
        if (settings.promoEnabled && (!settings.promoTitle || (!settings.promoImage && !settings.promoVideo))) {
          fail('Agrega un título y una imagen o video para publicar la promoción.');
        }
        await db.prepare("INSERT INTO shop_settings VALUES ('storefront', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
          .run(JSON.stringify(settings));
        return json(settings);
      }
      if (method === 'GET' && path === '/api/admin/me') return json(user);
      if (path === '/api/admin/staff' || path.startsWith('/api/admin/staff/')) {
        if (user.role !== 'boss') fail('Solo el jefe puede gestionar el personal.', 403);
        if (method === 'GET' && path === '/api/admin/staff') {
          return json(await db.prepare('SELECT username, name, role, active FROM staff ORDER BY name, username').all());
        }
        if (method === 'POST' && path === '/api/admin/staff') {
          const input = await body(req);
          const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
          const name = clean(input.name, 80);
          const { role, password: staffPassword } = input;
          if (!validStaffIdentifier(username) || username === 'jefe' || username === bossEmail || !name || !['admin', 'seller', 'delivery'].includes(role)) {
            fail('Revisa el nombre, el correo o usuario y el rol.');
          }
          if (!validStaffPassword(staffPassword)) {
            fail('La contraseña debe tener entre 12 y 128 caracteres.');
          }
          const salt = randomBytes(16).toString('hex');
          const created = await db.prepare('INSERT INTO staff(username, name, role, salt, secret) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
            .run(username, name, role, salt, deriveSecret(staffPassword, salt));
          if (!created.changes) fail('Ese usuario ya existe.', 409);
          return json({ ok: true }, 201);
        }
        const staffPath = path.match(/^\/api\/admin\/staff\/((?:[a-z0-9._@+-]|%40|%2b)+)$/i);
        if (method === 'PUT' && staffPath) {
          const { password: newPassword } = await body(req);
          if (!validStaffPassword(newPassword)) fail('La contraseña debe tener entre 12 y 128 caracteres.');
          const username = decodeURIComponent(staffPath[1]).toLowerCase();
          const salt = randomBytes(16).toString('hex');
          const secret = deriveSecret(newPassword, salt);
          await db.transaction(async () => {
            if (!(await db.prepare('UPDATE staff SET salt = ?, secret = ? WHERE username = ?').run(salt, secret, username)).changes) {
              fail('Cuenta no encontrada.', 404);
            }
            await db.prepare('DELETE FROM staff_sessions WHERE username = ?').run(username);
          });
          return json({ ok: true });
        }
        if (method === 'PATCH' && staffPath) {
          const { active } = await body(req);
          if (typeof active !== 'boolean') fail('Selecciona un estado válido.');
          const username = decodeURIComponent(staffPath[1]).toLowerCase();
          await db.transaction(async () => {
            if (!(await db.prepare('UPDATE staff SET active = ? WHERE username = ?').run(Number(active), username)).changes) fail('Cuenta no encontrada.', 404);
            if (!active) await db.prepare('DELETE FROM staff_sessions WHERE username = ?').run(username);
          });
          return json({ ok: true });
        }
      }
      if (method === 'POST' && path === '/api/admin/logout') {
        await db.prepare('DELETE FROM staff_sessions WHERE token = ?').run(session.token);
        res.setHeader('Set-Cookie', sessionCookie('', 0));
        return json({ ok: true });
      }
      if (method === 'GET' && path === '/api/admin/customers') {
        if (user.role !== 'boss') fail('Solo jefatura puede consultar los clientes.', 403);
        return json(await db.prepare('SELECT name, email, phone FROM customers ORDER BY id DESC').all());
      }
      if (path === '/api/admin/power-bi') {
        if (user.role !== 'boss') fail('Solo jefatura puede configurar y consultar Power BI.', 403);
        if (method === 'GET') {
          const stored = await db.prepare("SELECT value FROM shop_settings WHERE key = 'power_bi_url'").get();
          return json({ url: stored?.value ?? powerBiUrl });
        }
        if (method === 'PUT') {
          const { url } = await body(req);
          const validated = typeof url === 'string' && url.length <= 2048 ? powerBiEmbedUrl(url.trim()) : null;
          if (!validated) fail('Pega el enlace privado de Power BI que comienza con https://app.powerbi.com/reportEmbed.');
          await db.prepare("INSERT INTO shop_settings VALUES ('power_bi_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(validated);
          return json({ url: validated });
        }
      }
      if (method === 'GET' && path === '/api/admin/sales.csv') {
        if (user.role !== 'boss') fail('Solo jefatura puede exportar ventas.', 403);
        const rows = (await salesRows()).map(sale => [sale.sold_on, sale.channel, (sale.total / 100).toFixed(2)].join(','));
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="brisha-ventas.csv"',
          'Cache-Control': 'no-store'
        });
        return res.end(['Fecha,Canal,ImportePEN', ...rows].join('\r\n') + '\r\n');
      }
      const investmentsPath = path === '/api/admin/investments';
      const investment = path.match(/^\/api\/admin\/investments\/(\d+)$/);
      if (investmentsPath || investment) {
        if (user.role !== 'boss') fail('Solo jefatura puede gestionar inversiones.', 403);
        if (method === 'GET' && investmentsPath) {
          return json(await db.prepare('SELECT id, description, category, total, CAST(spent_on AS TEXT) AS spent_on FROM investments ORDER BY spent_on DESC, id DESC').all());
        }
        if ((method === 'POST' && investmentsPath) || (method === 'PUT' && investment)) {
          const input = await body(req);
          const description = clean(input.description, 160);
          const { total, category, date } = input;
          const validDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
          const today = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
          if (!description || !['Mercadería', 'Empaque', 'Publicidad', 'Envíos', 'Otros'].includes(category) ||
              !integer(total, 100000000) || !total || !validDate || Number.isNaN(validDate.getTime()) ||
              validDate.toISOString().slice(0, 10) !== date || date > today || date.startsWith('0000')) {
            fail('Revisa el concepto, categoría, importe y fecha.');
          }
          if (investment) {
            const result = await db.prepare('UPDATE investments SET description=?, category=?, total=?, spent_on=? WHERE id=?')
              .run(description, category, total, date, Number(investment[1]));
            if (!result.changes) fail('Inversión no encontrada.', 404);
          } else {
            await db.prepare('INSERT INTO investments(description, category, total, spent_on) VALUES (?, ?, ?, ?)').run(description, category, total, date);
          }
          return json({ ok: true }, investment ? 200 : 201);
        }
      }
      if (path === '/api/admin/sales') {
        if (user.role !== 'boss') fail('Solo jefatura puede consultar y registrar ventas.', 403);
        if (method === 'GET') return json(await salesRows());
        if (method === 'POST') {
          const { channel, total, date } = await body(req);
          const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
          const today = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
          if (!['TikTok', 'WhatsApp', 'Instagram'].includes(channel) || !integer(total, 100000000) || !total ||
              !parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || date > today) {
            fail('Revisa el canal, importe y fecha de la venta.');
          }
          await db.prepare('INSERT INTO channel_sales(channel,total,sold_on) VALUES (?,?,?)').run(channel,total,date);
          return json({ ok: true }, 201);
        }
      }
      if (method === 'GET' && path === '/api/admin/orders') {
        const query = user.role === 'delivery'
          ? "SELECT id, name, contact, items, total, status FROM orders WHERE status IN ('Listo para envío','Enviado','Entregado') ORDER BY created DESC"
          : 'SELECT id, name, contact, items, total, status, payment_method, payment_confirmed, (SELECT revision FROM payment_receipts WHERE order_id = orders.id) AS receipt_revision FROM orders ORDER BY created DESC';
        return json((await db.prepare(query).all()).map(order => ({ ...order, items: JSON.parse(order.items) })));
      }
      const receipt = path.match(/^\/api\/admin\/orders\/([A-F0-9]{16})\/receipt$/);
      if (method === 'GET' && receipt) {
        if (!['boss', 'admin'].includes(user.role)) fail('Tu cuenta no puede revisar comprobantes.', 403);
        const proof = await db.prepare('SELECT mime, image FROM payment_receipts WHERE order_id = ?').get(receipt[1]);
        if (!proof) fail('Comprobante no encontrado.', 404);
        res.writeHead(200, { 'Content-Type': proof.mime, 'Cache-Control': 'no-store' });
        return res.end(proof.image);
      }
      const paymentOrder = path.match(/^\/api\/admin\/orders\/([A-F0-9]{16})\/payment$/);
      if (method === 'PATCH' && paymentOrder) {
        if (!['boss', 'admin'].includes(user.role)) fail('Tu cuenta no puede confirmar pagos.', 403);
        const { confirmed, receiptRevision } = await body(req);
        if (typeof confirmed !== 'boolean') fail('Selecciona un estado de pago válido.');
        const revision = (await db.prepare('SELECT revision FROM payment_receipts WHERE order_id = ?').get(paymentOrder[1]))?.revision;
        if (confirmed && revision && receiptRevision !== revision) fail('El comprobante cambió. Actualiza los pedidos y revísalo de nuevo.', 409);
        const change = await db.prepare('UPDATE orders SET payment_confirmed = ? WHERE id = ? AND payment_method IS NOT NULL')
          .run(Number(confirmed), paymentOrder[1]);
        if (!change.changes) fail('No se encontró un pedido con método de pago.', 404);
        return json({ ok: true });
      }
      const order = path.match(/^\/api\/admin\/orders\/([A-F0-9]{16})$/);
      if (method === 'PATCH' && order) {
        const { status } = await body(req);
        if (!statuses.includes(status)) fail('Estado inválido.');
        const current = await db.prepare('SELECT status FROM orders WHERE id = ?').get(order[1]);
        if (!current) fail('Pedido no encontrado.', 404);
        if (user.role === 'delivery') {
          const next = { 'Listo para envío': 'Enviado', Enviado: 'Entregado' }[current.status];
          if (!next || status !== next) fail('Tu cuenta solo puede despachar o entregar pedidos listos.', 403);
        }
        const change = await db.prepare(`
          UPDATE orders SET status = ?,
          delivered_at = CASE WHEN CAST(? AS TEXT) = 'Entregado' THEN COALESCE(delivered_at, ${db.isPostgres ? "CURRENT_TIMESTAMP AT TIME ZONE 'UTC'" : 'CURRENT_TIMESTAMP'}) ELSE NULL END
          WHERE id = ? AND status = ?
        `).run(status, status, order[1], current.status);
        if (!change.changes) fail('El pedido cambió. Actualiza la página.', 409);
        return json({ ok: true });
      }
      const product = path.match(/^\/api\/admin\/products\/(\d+)$/);
      if (method === 'GET' && path === '/api/admin/products') {
        if (!['boss', 'admin'].includes(user.role)) fail('Tu cuenta no puede consultar el inventario.', 403);
        return json(await db.prepare('SELECT * FROM products ORDER BY id DESC').all());
      }
      if (method === 'PATCH' && product) {
        if (!['boss', 'admin'].includes(user.role)) fail('Tu cuenta no puede editar el inventario.', 403);
        const { published } = await body(req);
        if (typeof published !== 'boolean') fail('Selecciona un estado de publicación válido.');
        const result = await db.prepare('UPDATE products SET published = ? WHERE id = ?').run(Number(published), Number(product[1]));
        if (!result.changes) fail('Producto no encontrado.', 404);
        return json({ ok: true });
      }
      if ((method === 'POST' && path === '/api/admin/products') || (method === 'PUT' && product)) {
        if (!['boss', 'admin'].includes(user.role)) fail('Tu cuenta no puede editar el inventario.', 403);
        const input = await body(req);
        const name = clean(input.name, 90);
        const description = clean(input.description, 400);
        const image = clean(input.image, 1000);
        const { category, price, stock } = input;
        if (!name || !categories.includes(category) || !integer(price, 1000000) || !price || !integer(stock, 100000)) fail('Revisa el nombre, categoría, precio y stock.');
        if (image && !URL.canParse(image)) fail('Ingresa una URL válida para la foto.');
        if (image && new URL(image).protocol !== 'https:') fail('La foto debe usar HTTPS.');
        const fields = [name, category, description, price, stock, image];
        const brand = input.brand === undefined ? null : clean(input.brand, 80);
        const model = input.model === undefined ? null : clean(input.model, 80);
        if (product) {
          if (!(await db.prepare('UPDATE products SET name=?, category=?, description=?, price=?, stock=?, image=?, brand=COALESCE(?, brand), model=COALESCE(?, model) WHERE id=?').run(...fields, brand, model, Number(product[1]))).changes) fail('Producto no encontrado.', 404);
        } else await db.prepare('INSERT INTO products(name, category, description, price, stock, image, brand, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...fields, brand ?? '', model ?? '');
        return json({ ok: true });
      }
    }
    fail('Página no encontrada.', 404);
  } catch (error) {
    if (!error.status) console.error(error);
    json({ error: error.status ? error.message : 'Ocurrió un error en el servidor.' }, error.status || 500);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer(handler);
  server.listen(Number(process.env.PORT || 3000), () => {
    console.log('Brisha Glam está lista en http://localhost:' + server.address().port);
  });
}
