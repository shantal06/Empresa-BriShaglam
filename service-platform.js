import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { customerSession } from './customer.js';
async function body(req) { const chunks=[]; let size=0; for await (const chunk of req) { size+=chunk.length; if(size>30000) throw Object.assign(new Error('Solicitud demasiado grande.'),{status:413}); chunks.push(chunk); } try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw Object.assign(new Error('Solicitud JSON inválida.'),{status:400}); } }

const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('hex');
const passwordHash = (value, salt) => scryptSync(value, salt, 64).toString('hex');
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const clean = (value, max = 180) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

export async function createServicePlatform(db) {
  const schema = `
    CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Belleza',
      description TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL CHECK(price >= 0),
      duration INTEGER NOT NULL DEFAULT 60 CHECK(duration BETWEEN 15 AND 480),
      image TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS service_employees (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      salt TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS service_invites (
      token_hash TEXT PRIMARY KEY, employee_id TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS service_sessions (
      token_hash TEXT PRIMARY KEY, employee_id TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL, service_id TEXT NOT NULL,
      employee_id TEXT, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
      modality TEXT NOT NULL DEFAULT 'local', address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pendiente',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS appointments_time ON appointments(starts_at, ends_at, status);
    CREATE INDEX IF NOT EXISTS appointments_customer ON appointments(customer_id, starts_at);
    CREATE TABLE IF NOT EXISTS service_password_resets (
      token_hash TEXT PRIMARY KEY, employee_id TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
    );
  `;
  if (db.isPostgres) await db.prepare(schema.replaceAll(';', ';')).run().catch(async () => {
    for (const statement of schema.split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  });
  else db.exec(schema);

  async function sendMail(to, subject, textBody, htmlBody) {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, SITE_URL } = process.env;
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SITE_URL) throw Object.assign(new Error('El correo aún no está configurado. Añade SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS y SITE_URL.'), { status: 503 });
    const nodemailer = await import('nodemailer');
    const transport = nodemailer.default.createTransport({
      host: SMTP_HOST, port: Number(SMTP_PORT || 587),
      secure: Number(SMTP_PORT || 587) === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS }
    });
    await transport.sendMail({ from: SMTP_FROM || SMTP_USER, to, subject, text: textBody, html: htmlBody });
  }

  function cookie(res, name, value, maxAge) {
    const secure = (process.env.VERCEL || process.env.SECURE_COOKIES === '1') ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
  }
  async function employeeSession(req) {
    const raw = req.headers.cookie?.match(/(?:^|;\s*)brisha_employee=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (!raw) return null;
    return db.prepare(`SELECT e.id, e.name, e.email FROM service_employees e
      JOIN service_sessions s ON s.employee_id=e.id
      WHERE s.token_hash=? AND s.expires>?`).get(hash(raw), Date.now());
  }
  async function activateEmployee(req, json) {
    const input = await body(req);
    if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) fail('Usa una contraseña de 12 a 128 caracteres.');
    const raw = clean(input.token,128);
    const invite = await db.prepare('SELECT employee_id FROM service_invites WHERE token_hash=? AND expires>? AND used=0').get(hash(raw),Date.now());
    if (!invite) fail('La invitación venció o ya fue utilizada.',410);
    const salt = randomBytes(16).toString('hex');
    await db.transaction(async()=>{
      const updated = await db.prepare('UPDATE service_invites SET used=1 WHERE token_hash=? AND used=0').run(hash(raw));
      if (!updated.changes) fail('La invitación ya fue utilizada.',410);
      await db.prepare('UPDATE service_employees SET salt=?,secret=? WHERE id=?').run(salt,passwordHash(input.password,salt),invite.employee_id);
    });
    return json({ok:true});
  }
  async function publicHandler(path, req, res, json) {
    const { method } = req;
    if (method === 'GET' && path === '/api/services') {
      return json(await db.prepare('SELECT id,name,category,description,price,duration,image FROM services WHERE active=1 ORDER BY category,name').all());
    }
    if (method === 'GET' && path === '/api/appointments/availability') {
      const url = new URL(req.url, 'http://localhost');
      const date = url.searchParams.get('date');
      const serviceId = url.searchParams.get('service');
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date || '') || !serviceId) fail('Selecciona una fecha y un servicio.');
      const service = await db.prepare('SELECT duration FROM services WHERE id=? AND active=1').get(serviceId);
      if (!service) fail('Servicio no disponible.', 404);
      const day = new Date(date + 'T00:00:00-05:00');
      const weekday = day.getDay();
      if (weekday === 0) return json({ slots: [] });
      const appointments = await db.prepare("SELECT starts_at,ends_at FROM appointments WHERE substr(starts_at,1,10)=? AND status NOT IN ('cancelada','rechazada')").all(date);
      const slots = [];
      for (let minutes = 9 * 60; minutes + service.duration <= 19 * 60; minutes += 30) {
        if (weekday === 6 && minutes >= 15 * 60) continue;
        const start = new Date(day.getTime() + minutes * 60000);
        const end = new Date(start.getTime() + service.duration * 60000);
        const overlaps = appointments.some(a => new Date(a.starts_at) < end && new Date(a.ends_at) > start);
        if (!overlaps && start.getTime() > Date.now()) slots.push(start.toISOString());
      }
      return json({ slots });
    }
    if (method === 'POST' && path === '/api/appointments') {
      const customer = await customerSession(db, req);
      if (!customer) fail('Inicia sesión como cliente para reservar.', 401);
      if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SITE_URL) fail('El correo aún no está configurado por administración.',503);
      const input = await body(req);
      const service = await db.prepare('SELECT * FROM services WHERE id=? AND active=1').get(clean(input.serviceId, 80));
      if (!service) fail('El servicio ya no está disponible.', 404);
      const start = new Date(input.startsAt);
      if (!Number.isFinite(start.getTime()) || start.getTime() <= Date.now() || start.getSeconds() !== 0) fail('Selecciona un horario futuro válido.');
      const end = new Date(start.getTime() + service.duration * 60000);
      const modality = ['local','domicilio'].includes(input.modality) ? input.modality : 'local';
      const address = modality === 'domicilio' ? clean(input.address, 240) : '';
      if (modality === 'domicilio' && address.length < 8) fail('Ingresa la dirección para la atención a domicilio.');
      const id = randomBytes(8).toString('hex').toUpperCase();
      await db.transaction(async () => {
        const clash = await db.prepare("SELECT id FROM appointments WHERE status NOT IN ('cancelada','rechazada') AND starts_at < ? AND ends_at > ?").get(end.toISOString(), start.toISOString());
        if (clash) fail('Ese horario acaba de ser reservado. Elige otro.', 409);
        await db.prepare('INSERT INTO appointments(id,customer_id,service_id,starts_at,ends_at,modality,address,notes) VALUES(?,?,?,?,?,?,?,?)')
          .run(id, customer.id, service.id, start.toISOString(), end.toISOString(), modality, address, clean(input.notes, 500));
      });
      const when = start.toLocaleString('es-PE', { dateStyle:'long', timeStyle:'short', timeZone:'America/Lima' });
      await sendMail(customer.email, 'Solicitud de cita · Brisha.Glam', `Hola ${customer.name}, recibimos tu solicitud para ${service.name} el ${when}. Código: ${id}. Te avisaremos cuando sea confirmada.`, `<p>Hola ${customer.name},</p><p>Recibimos tu solicitud para <b>${service.name}</b> el ${when}.</p><p>Código: <b>${id}</b>. Te avisaremos cuando sea confirmada.</p>`);
      return json({ id, status:'pendiente' }, 201);
    }
    if (method === 'PATCH' && path.startsWith('/api/customer/appointments/')) {
      const customer = await customerSession(db, req);
      if (!customer) fail('Inicia sesión.',401);
      const id = path.split('/').pop();
      const result = await db.prepare("UPDATE appointments SET status='cancelada' WHERE id=? AND customer_id=? AND status IN ('pendiente','confirmada') AND starts_at>?").run(id,customer.id,new Date().toISOString());
      if (!result.changes) fail('No se pudo cancelar: revisa si la cita existe o ya pasó.',409);
      const record = await db.prepare('SELECT s.name AS service_name,a.starts_at FROM appointments a JOIN services s ON s.id=a.service_id WHERE a.id=?').get(id);
      if (record) {
        const when = new Date(record.starts_at).toLocaleString('es-PE',{dateStyle:'long',timeStyle:'short',timeZone:'America/Lima'});
        await sendMail(customer.email,'Cancelación de cita · Brisha.Glam',`Tu cita de ${record.service_name} del ${when} fue cancelada.`,`<p>Tu cita de <b>${record.service_name}</b> del ${when} fue cancelada.</p>`);
      }
      return json({ok:true});
    }
    if (method === 'GET' && path === '/api/customer/appointments') {
      const customer = await customerSession(db, req);
      if (!customer) fail('Inicia sesión.', 401);
      return json(await db.prepare(`SELECT a.id,a.starts_at,a.ends_at,a.status,a.modality,a.address,a.notes,s.name AS service_name,s.price
        FROM appointments a JOIN services s ON s.id=a.service_id WHERE a.customer_id=? ORDER BY a.starts_at DESC`).all(customer.id));
    }
    if (method === 'POST' && path === '/api/employee/login') {
      const input = await body(req);
      const email = clean(input.email,254).toLowerCase();
      const employee = await db.prepare('SELECT * FROM service_employees WHERE email=? AND active=1').get(email);
      const supplied = typeof input.password === 'string' ? input.password : '';
      const salt = employee?.salt || 'brisha-login-fallback';
      const derived = passwordHash(supplied, salt);
      const expected = employee?.secret || '0'.repeat(128);
      if (!timingSafeEqual(Buffer.from(derived,'hex'),Buffer.from(expected,'hex')) || !employee) fail('Correo o contraseña incorrectos.',401);
      const raw = token();
      await db.prepare('INSERT INTO service_sessions(token_hash,employee_id,expires) VALUES(?,?,?)').run(hash(raw),employee.id,Date.now()+28800000);
      cookie(res,'brisha_employee',raw,28800);
      return json({ok:true});
    }
    if (method === 'GET' && path === '/api/employee/me') {
      const employee = await employeeSession(req);
      if (!employee) fail('Inicia sesión.',401);
      return json(employee);
    }
    if (method === 'POST' && path === '/api/employee/logout') {
      const raw = req.headers.cookie?.match(/(?:^|;\s*)brisha_employee=([a-f0-9]{64})(?:;|$)/)?.[1];
      if (raw) await db.prepare('DELETE FROM service_sessions WHERE token_hash=?').run(hash(raw));
      cookie(res,'brisha_employee','',0);
      return json({ok:true});
    }
    if (method === 'GET' && path === '/api/employee/appointments') {
      const employee = await employeeSession(req);
      if (!employee) fail('Inicia sesión.',401);
      return json(await db.prepare(`SELECT a.id,a.starts_at,a.ends_at,a.status,a.modality,a.address,a.notes,c.name AS customer_name,c.email AS customer_email,c.phone AS customer_phone,s.name AS service_name
        FROM appointments a JOIN customers c ON c.id=a.customer_id JOIN services s ON s.id=a.service_id
        WHERE a.employee_id=? AND a.starts_at >= ? ORDER BY a.starts_at`).all(employee.id,new Date(Date.now()-86400000).toISOString()));
    }
    if (method === 'PATCH' && path.startsWith('/api/employee/appointments/')) {
      const employee = await employeeSession(req);
      if (!employee) fail('Inicia sesión.',401);
      const id = path.split('/').pop();
      const input = await body(req);
      if (!['atendida','cancelada'].includes(input.status)) fail('Estado no válido.');
      const result = await db.prepare("UPDATE appointments SET status=? WHERE id=? AND employee_id=? AND status IN ('pendiente','confirmada')").run(input.status,id,employee.id);
      if (!result.changes) fail('Cita no encontrada o ya finalizada.',404);
      return json({ok:true});
    }
    if (method === 'POST' && path === '/api/employee/forgot-password') {
      const { email } = await body(req);
      const employee = await db.prepare('SELECT id,email FROM service_employees WHERE email=? AND active=1').get(clean(email,254).toLowerCase());
      if (employee) {
        const raw = token();
        await db.prepare('INSERT INTO service_password_resets(token_hash,employee_id,expires) VALUES(?,?,?)').run(hash(raw),employee.id,Date.now()+900000);
        const link = `${process.env.SITE_URL}/empleado/restablecer?token=${raw}`;
        await sendMail(employee.email,'Restablece tu contraseña · Brisha.Glam',`El enlace vence en 15 minutos: ${link}`,`<p><a href="${link}">Restablecer contraseña</a></p><p>El enlace vence en 15 minutos y solo se puede usar una vez.</p>`);
      }
      return json({ok:true,message:'Si el correo está registrado, recibirás un enlace.'});
    }
    if (method === 'POST' && path === '/api/employee/reset-password') {
      const input = await body(req);
      if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) fail('Usa una contraseña de 12 a 128 caracteres.');
      const reset = await db.prepare('SELECT employee_id FROM service_password_resets WHERE token_hash=? AND expires>? AND used=0').get(hash(clean(input.token,128)),Date.now());
      if (!reset) fail('El enlace venció o ya fue utilizado.',410);
      const salt = randomBytes(16).toString('hex');
      await db.transaction(async()=>{
        const result = await db.prepare('UPDATE service_password_resets SET used=1 WHERE token_hash=? AND used=0').run(hash(input.token));
        if (!result.changes) fail('El enlace ya fue utilizado.',410);
        await db.prepare('UPDATE service_employees SET salt=?,secret=? WHERE id=?').run(salt,passwordHash(input.password,salt),reset.employee_id);
        await db.prepare('DELETE FROM service_sessions WHERE employee_id=?').run(reset.employee_id);
      });
      return json({ok:true});
    }
    return false;
  }

  async function adminHandler(path, req, res, json, user) {
    if (!path.startsWith('/api/admin/services') && !path.startsWith('/api/admin/appointments') && !path.startsWith('/api/admin/employees') && !path.startsWith('/api/admin/service-reports')) return false;
    if (!user || !['boss','admin'].includes(user.role)) fail('No tienes permisos para administrar servicios y citas.',403);
    const { method } = req;
    if (path === '/api/admin/services' && method === 'GET') return json(await db.prepare('SELECT * FROM services ORDER BY category,name').all());
    if (path === '/api/admin/services' && method === 'POST') {
      const input = await body(req), name = clean(input.name,100), category = clean(input.category,60) || 'Belleza';
      const price = Number(input.price), duration = Number(input.duration);
      if (!name || !Number.isSafeInteger(price) || price < 0 || price > 100000 || !Number.isInteger(duration) || duration < 15 || duration > 480) fail('Revisa nombre, precio y duración.');
      const id = randomBytes(10).toString('hex');
      await db.prepare('INSERT INTO services(id,name,category,description,price,duration,image) VALUES(?,?,?,?,?,?,?)').run(id,name,category,clean(input.description,500),price,duration,clean(input.image,1000));
      return json({id},201);
    }
    const serviceMatch = path.match(/^\/api\/admin\/services\/([a-f0-9]+)$/);
    if (serviceMatch && method === 'PUT') {
      const input = await body(req), price = Number(input.price), duration = Number(input.duration);
      if (!clean(input.name,100) || !Number.isSafeInteger(price) || price < 0 || !Number.isInteger(duration) || duration < 15 || duration > 480) fail('Revisa los datos del servicio.');
      const result = await db.prepare('UPDATE services SET name=?,category=?,description=?,price=?,duration=?,image=?,active=? WHERE id=?').run(clean(input.name,100),clean(input.category,60)||'Belleza',clean(input.description,500),price,duration,clean(input.image,1000),input.active===false?0:1,serviceMatch[1]);
      if (!result.changes) fail('Servicio no encontrado.',404);
      return json({ok:true});
    }
    if (path === '/api/admin/employees' && method === 'GET') return json(await db.prepare('SELECT id,name,email,active FROM service_employees ORDER BY name').all());
    if (path === '/api/admin/employees' && method === 'POST') {
      const input = await body(req), name = clean(input.name,100), email = clean(input.email,254).toLowerCase();
      if (!name || !validEmail(email)) fail('Ingresa nombre y correo válidos.');
      const id = randomBytes(12).toString('hex'), salt = randomBytes(16).toString('hex');
      await db.prepare('INSERT INTO service_employees(id,name,email,salt,secret) VALUES(?,?,?,?,?)').run(id,name,email,salt,passwordHash(randomBytes(32).toString('hex'),salt));
      const raw = token();
      await db.prepare('INSERT INTO service_invites(token_hash,employee_id,expires) VALUES(?,?,?)').run(hash(raw),id,Date.now()+86400000);
      const link = `${process.env.SITE_URL}/empleado/activar?token=${raw}`;
      await sendMail(email,'Invitación al equipo · Brisha.Glam',`Hola ${name}, activa tu cuenta: ${link}. El enlace vence en 24 horas.`,`<p>Hola ${name},</p><p><a href="${link}">Activa tu cuenta y crea tu contraseña</a></p><p>El enlace vence en 24 horas.</p>`);
      return json({ok:true},201);
    }
    if (path === '/api/employee/activate' && method === 'POST') {
      const input = await body(req);
      if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) fail('Usa una contraseña de 12 a 128 caracteres.');
      const invite = await db.prepare('SELECT employee_id FROM service_invites WHERE token_hash=? AND expires>? AND used=0').get(hash(clean(input.token,128)),Date.now());
      if (!invite) fail('La invitación venció o ya fue utilizada.',410);
      const salt = randomBytes(16).toString('hex');
      await db.transaction(async()=>{
        const updated = await db.prepare('UPDATE service_invites SET used=1 WHERE token_hash=? AND used=0').run(hash(input.token));
        if (!updated.changes) fail('La invitación ya fue utilizada.',410);
        await db.prepare('UPDATE service_employees SET salt=?,secret=? WHERE id=?').run(salt,passwordHash(input.password,salt),invite.employee_id);
      });
      return json({ok:true});
    }
    if (path === '/api/admin/appointments' && method === 'GET') {
      return json(await db.prepare(`SELECT a.id,a.starts_at,a.ends_at,a.status,a.modality,a.address,a.notes,c.name AS customer_name,c.email AS customer_email,c.phone AS customer_phone,s.name AS service_name,s.price,e.name AS employee_name
        FROM appointments a JOIN customers c ON c.id=a.customer_id JOIN services s ON s.id=a.service_id LEFT JOIN service_employees e ON e.id=a.employee_id ORDER BY a.starts_at DESC`).all());
    }
    const appointmentMatch = path.match(/^\/api\/admin\/appointments\/([A-Fa-f0-9]+)$/);
    if (appointmentMatch && method === 'PATCH') {
      const input = await body(req);
      if (!['confirmada','cancelada','rechazada'].includes(input.status)) fail('Estado no válido.');
      if (input.employeeId !== undefined && input.employeeId !== null) {
        const assigned = await db.prepare('SELECT id FROM service_employees WHERE id=? AND active=1').get(clean(input.employeeId,80));
        if (!assigned) fail('Selecciona una persona del equipo activa.');
      }
      const result = await db.prepare('UPDATE appointments SET status=?, employee_id=COALESCE(?,employee_id) WHERE id=?').run(input.status,input.employeeId===undefined?null:input.employeeId,appointmentMatch[1]);
      if (!result.changes) fail('Cita no encontrada.',404);
      const record = await db.prepare('SELECT c.email,c.name,s.name AS service_name,a.starts_at FROM appointments a JOIN customers c ON c.id=a.customer_id JOIN services s ON s.id=a.service_id WHERE a.id=?').get(appointmentMatch[1]);
      if (record) {
        const when = new Date(record.starts_at).toLocaleString('es-PE',{dateStyle:'long',timeStyle:'short',timeZone:'America/Lima'});
        await sendMail(record.email,'Actualización de tu cita · Brisha.Glam',`Hola ${record.name}, tu cita de ${record.service_name} está ${input.status} para ${when}.`,`<p>Hola ${record.name}, tu cita de <b>${record.service_name}</b> está <b>${input.status}</b> para ${when}.</p>`);
      }
      return json({ok:true});
    }
    if (path === '/api/admin/service-reports' && method === 'GET') {
      const rows = await db.prepare(`SELECT s.name AS service_name,COUNT(a.id) AS bookings,COALESCE(SUM(CASE WHEN a.status='atendida' THEN s.price ELSE 0 END),0) AS revenue
        FROM services s LEFT JOIN appointments a ON a.service_id=s.id GROUP BY s.id,s.name ORDER BY bookings DESC`).all();
      return json(rows);
    }
    return false;
  }

  return { publicHandler, adminHandler };
}
