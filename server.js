require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');
const { hashPin, verifyPin, validPin, PERMISSIONS } = require('./lib/pin');
const bkash = require('./lib/bkash');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', 1); // set when running behind nginx / a load balancer
app.use(express.json({ limit: '1mb' }));

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Static files + front-end libraries served locally (no CDN needed)
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/gsap', express.static(path.join(__dirname, 'node_modules/gsap/dist')));
app.use('/vendor/chart.js', express.static(path.join(__dirname, 'node_modules/chart.js/dist')));
app.get('/vendor/qrcode.js', (req, res) => res.sendFile(path.join(__dirname, 'node_modules/qrcode-generator/dist/qrcode.js')));

const q = (text, params) => pool.query(text, params);
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
app.get('/healthz', wrap(async (req, res) => {
  await q('SELECT 1');
  res.json({ status: 'ok' });
}));
const round2 = (n) => Math.round(n * 100) / 100;
const BD_PHONE = /^(\+?88)?01[3-9]\d{8}$/;
const cleanPhone = (p) => String(p || '').replace(/[\s-]/g, '');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- Settings ----------
// Keys starting with "_" are private (never sent to the browser).
async function getSettings({ includePrivate = false } = {}) {
  const { rows } = await q('SELECT key, value FROM settings');
  return Object.fromEntries(rows.filter((r) => includePrivate || !r.key.startsWith('_')).map((r) => [r.key, r.value]));
}

// ---------- Sessions: signed token "staffId.expiry.mac" ----------
let SECRET = null;
async function secret() {
  if (SECRET) return SECRET;
  if (process.env.SESSION_SECRET) return (SECRET = process.env.SESSION_SECRET);
  const { rows } = await q("SELECT value FROM settings WHERE key='_session_secret'");
  if (rows[0]) return (SECRET = rows[0].value);
  const s = crypto.randomBytes(32).toString('hex');
  await q("INSERT INTO settings(key,value) VALUES('_session_secret',$1) ON CONFLICT(key) DO NOTHING", [s]);
  return (SECRET = s);
}
const mac = async (payload) => crypto.createHmac('sha256', await secret()).update(payload).digest('hex');
async function makeToken(staffId) {
  const payload = `${staffId}.${Date.now() + 12 * 3600 * 1000}`;
  return `${payload}.${await mac(payload)}`;
}
async function readToken(token) {
  const [id, exp, sig] = String(token || '').split('.');
  if (!id || !exp || !sig || Number(exp) < Date.now()) return null;
  const good = await mac(`${id}.${exp}`);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return Number(id);
}

const allPerms = Object.keys(PERMISSIONS);
const permsOf = (s) => (s.role === 'admin' ? allPerms : (s.permissions || []).filter((p) => p !== 'staff'));
const publicStaff = (s) => ({ id: s.id, name: s.name, phone: s.phone, role: s.role, permissions: permsOf(s), active: s.active, last_login: s.last_login, created_at: s.created_at });

// auth()             → any logged-in staff
// auth('menu')       → needs that page permission
// auth('orders','pos') → needs any one of them
// auth('admin')      → admins only
function auth(...need) {
  return wrap(async (req, res, next) => {
    const id = await readToken((req.get('authorization') || '').replace(/^Bearer /, ''));
    if (!id) return res.status(401).json({ error: 'Please log in with your PIN' });
    const { rows: [s] } = await q('SELECT * FROM staff WHERE id=$1 AND active', [id]);
    if (!s) return res.status(401).json({ error: 'Your account is disabled. Ask the admin.' });
    req.staff = s;
    if (need.includes('admin') && s.role !== 'admin') return res.status(403).json({ error: 'Only an admin can do this' });
    const perms = permsOf(s);
    if (need.length && !need.includes('admin') && !need.some((p) => perms.includes(p))) {
      return res.status(403).json({ error: "You don't have access to this page. Ask the admin." });
    }
    next();
  });
}

// Simple brute-force guard: 5 wrong PINs from one address → wait 60 s
const failures = new Map();
app.post('/api/auth/login', wrap(async (req, res) => {
  const key = req.ip;
  const f = failures.get(key);
  if (f && f.until > Date.now()) throw new HttpError(429, `Too many wrong PINs. Try again in ${Math.ceil((f.until - Date.now()) / 1000)} s.`);
  const pin = String(req.body.pin || '');
  const { rows } = await q('SELECT * FROM staff WHERE active');
  const s = validPin(pin) ? rows.find((r) => verifyPin(pin, r.pin_hash)) : null;
  if (!s) {
    const expired = f && f.until && f.until <= Date.now();
    const n = (expired ? 0 : f?.count || 0) + 1;
    failures.set(key, { count: n, until: n >= 5 ? Date.now() + 60000 : 0 });
    throw new HttpError(401, 'Wrong PIN');
  }
  failures.delete(key);
  await q('UPDATE staff SET last_login=now() WHERE id=$1', [s.id]);
  res.json({ token: await makeToken(s.id), user: publicStaff(s) });
}));
app.get('/api/auth/me', auth(), (req, res) => res.json({ ...publicStaff(req.staff), all_permissions: PERMISSIONS }));

// ---------- Staff (admin only) ----------
async function pinTaken(pin, exceptId) {
  const { rows } = await q('SELECT id, pin_hash FROM staff WHERE active AND id<>$1', [exceptId || 0]);
  return rows.some((r) => verifyPin(pin, r.pin_hash));
}
function cleanPerms(list) {
  return [...new Set((Array.isArray(list) ? list : []).filter((p) => allPerms.includes(p) && p !== 'staff'))];
}
app.get('/api/staff', auth('admin'), wrap(async (req, res) => {
  const { rows } = await q('SELECT * FROM staff ORDER BY role, name');
  res.json({ staff: rows.map(publicStaff), permissions: Object.fromEntries(Object.entries(PERMISSIONS).filter(([k]) => k !== 'staff')) });
}));
app.post('/api/staff', auth('admin'), wrap(async (req, res) => {
  const { name, phone, role, pin, permissions } = req.body;
  if (!String(name || '').trim()) throw new HttpError(400, 'Name is required');
  if (!validPin(pin)) throw new HttpError(400, 'PIN must be 4 to 8 digits');
  if (await pinTaken(pin)) throw new HttpError(400, 'This PIN is already used by someone else. Choose another.');
  const r = role === 'admin' ? 'admin' : 'staff';
  const { rows: [s] } = await q('INSERT INTO staff(name,phone,role,pin_hash,permissions) VALUES($1,$2,$3,$4,$5) RETURNING *',
    [String(name).trim(), phone || '', r, hashPin(pin), r === 'admin' ? [] : cleanPerms(permissions)]);
  res.status(201).json(publicStaff(s));
}));
app.put('/api/staff/:id', auth('admin'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { rows: [cur] } = await q('SELECT * FROM staff WHERE id=$1', [id]);
  if (!cur) throw new HttpError(404, 'Staff not found');
  const b = req.body;
  const role = b.role ? (b.role === 'admin' ? 'admin' : 'staff') : cur.role;
  const active = 'active' in b ? !!b.active : cur.active;
  if (id === req.staff.id && (role !== 'admin' || !active)) throw new HttpError(400, "You can't remove your own admin access");
  if (cur.role === 'admin' && (role !== 'admin' || !active)) {
    const { rows: [{ n }] } = await q("SELECT count(*)::int AS n FROM staff WHERE role='admin' AND active AND id<>$1", [id]);
    if (!n) throw new HttpError(400, 'There must be at least one active admin');
  }
  let pinHash = cur.pin_hash;
  if (b.pin) {
    if (!validPin(b.pin)) throw new HttpError(400, 'PIN must be 4 to 8 digits');
    if (await pinTaken(b.pin, id)) throw new HttpError(400, 'This PIN is already used by someone else. Choose another.');
    pinHash = hashPin(b.pin);
  }
  const { rows: [s] } = await q('UPDATE staff SET name=$1, phone=$2, role=$3, permissions=$4, active=$5, pin_hash=$6 WHERE id=$7 RETURNING *',
    [String(b.name ?? cur.name).trim() || cur.name, b.phone ?? cur.phone, role, role === 'admin' ? [] : cleanPerms(b.permissions ?? cur.permissions), active, pinHash, id]);
  res.json(publicStaff(s));
}));
app.delete('/api/staff/:id', auth('admin'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.staff.id) throw new HttpError(400, "You can't delete your own account");
  const { rows: [cur] } = await q('SELECT role FROM staff WHERE id=$1', [id]);
  if (cur?.role === 'admin') {
    const { rows: [{ n }] } = await q("SELECT count(*)::int AS n FROM staff WHERE role='admin' AND active AND id<>$1", [id]);
    if (!n) throw new HttpError(400, 'There must be at least one active admin');
  }
  await q('DELETE FROM staff WHERE id=$1', [id]);
  res.status(204).end();
}));

app.get('/api/settings', wrap(async (req, res) => res.json({ ...(await getSettings()), bkash_mode: bkash.mode() })));
app.put('/api/settings', auth('settings'), wrap(async (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) {
    if (k.startsWith('_') || k === 'bkash_mode') continue;
    await q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value', [k, String(v)]);
  }
  res.json(await getSettings());
}));

// ---------- Menu ----------
app.get('/api/categories', wrap(async (req, res) => {
  const { rows } = await q(`SELECT c.*, count(m.id)::int AS item_count FROM categories c
    LEFT JOIN menu_items m ON m.category_id=c.id AND m.available GROUP BY c.id ORDER BY c.sort`);
  res.json(rows);
}));

app.get('/api/menu', wrap(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.category) { params.push(req.query.category); where.push(`c.slug=$${params.length}`); }
  if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`(m.name ILIKE $${params.length} OR m.name_bn ILIKE $${params.length} OR m.description ILIKE $${params.length})`); }
  if (req.query.popular) where.push('m.popular');
  if (!req.query.all) where.push('m.available');
  const { rows } = await q(`SELECT m.*, m.price::float AS price, m.rating::float AS rating, c.slug AS category, c.name AS category_name
    FROM menu_items m JOIN categories c ON c.id=m.category_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.sort, m.popular DESC, m.name`, params);
  res.json(rows);
}));

// Remove an uploaded photo file when no menu item uses it any more
async function dropUnusedUpload(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  const { rows } = await q('SELECT 1 FROM menu_items WHERE image=$1 LIMIT 1', [url]);
  if (!rows.length) fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(url))).catch(() => {});
}

const menuFields = ['category_id', 'name', 'name_bn', 'description', 'price', 'image', 'spicy', 'is_veg', 'popular', 'available', 'prep_minutes'];
app.post('/api/menu', auth('menu'), wrap(async (req, res) => {
  const b = req.body;
  if (!b.name || !b.category_id || !(Number(b.price) >= 0)) throw new HttpError(400, 'name, category_id and price are required');
  const { rows } = await q(`INSERT INTO menu_items(category_id,name,name_bn,description,price,image,spicy,is_veg,popular,available,prep_minutes)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
  [b.category_id, b.name, b.name_bn || b.name, b.description || '', b.price, b.image || '', b.spicy || 0, !!b.is_veg, !!b.popular, b.available !== false, b.prep_minutes || 15]);
  res.status(201).json(rows[0]);
}));
app.put('/api/menu/:id', auth('menu'), wrap(async (req, res) => {
  const { rows: [old] } = await q('SELECT image FROM menu_items WHERE id=$1', [req.params.id]);
  if (!old) throw new HttpError(404, 'Item not found');
  const sets = []; const params = [];
  for (const f of menuFields) if (f in req.body) { params.push(req.body[f]); sets.push(`${f}=$${params.length}`); }
  if (!sets.length) throw new HttpError(400, 'Nothing to update');
  params.push(req.params.id);
  const { rows } = await q(`UPDATE menu_items SET ${sets.join(',')} WHERE id=$${params.length} RETURNING *`, params);
  if (old.image !== rows[0].image) await dropUnusedUpload(old.image);
  res.json(rows[0]);
}));
app.delete('/api/menu/:id', auth('menu'), wrap(async (req, res) => {
  const { rows: [old] } = await q('DELETE FROM menu_items WHERE id=$1 RETURNING image', [req.params.id]);
  if (old) await dropUnusedUpload(old.image);
  res.status(204).end();
}));

// Photo upload: send the file body with Content-Type image/jpeg or image/png (max 5 MB)
app.post('/api/uploads', auth('menu'), express.raw({ type: ['image/jpeg', 'image/png'], limit: '5mb' }), wrap(async (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'Choose a JPG or PNG image (max 5 MB)');
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!isJpg && !isPng) throw new HttpError(400, 'Only JPG, JPEG or PNG images are allowed');
  const name = `menu-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${isPng ? 'png' : 'jpg'}`;
  await fs.promises.writeFile(path.join(UPLOAD_DIR, name), buf);
  res.status(201).json({ url: `/uploads/${name}` });
}));

// ---------- Tables & QR ----------
app.get('/api/tables', auth('pos', 'tables', 'orders'), wrap(async (req, res) => {
  const { rows } = await q(`SELECT t.*, EXISTS(SELECT 1 FROM orders o WHERE o.table_id=t.id
      AND o.status NOT IN ('completed','cancelled')) AS occupied
    FROM restaurant_tables t ORDER BY t.zone, t.id`);
  const perms = permsOf(req.staff);
  res.json(perms.includes('tables') ? rows : rows.map(({ qr_token, ...t }) => t));
}));
// Public: what the customer's phone sees after scanning
app.get('/api/tables/by-token/:token', wrap(async (req, res) => {
  const { rows: [t] } = await q('SELECT id, label, seats, zone FROM restaurant_tables WHERE qr_token=$1', [req.params.token]);
  if (!t) throw new HttpError(404, 'This QR code is no longer valid. Please ask the staff.');
  res.json(t);
}));
app.post('/api/tables', auth('tables'), wrap(async (req, res) => {
  const { label, seats, zone } = req.body;
  if (!String(label || '').trim()) throw new HttpError(400, 'Table name is required');
  const { rows } = await q('INSERT INTO restaurant_tables(label,seats,zone) VALUES($1,$2,$3) RETURNING *', [String(label).trim(), Number(seats) || 4, zone || 'Main Hall']);
  res.status(201).json(rows[0]);
}));
app.put('/api/tables/:id', auth('tables'), wrap(async (req, res) => {
  const { label, seats, zone, regenerate } = req.body;
  const { rows: [t] } = await q(`UPDATE restaurant_tables SET label=COALESCE($1,label), seats=COALESCE($2,seats), zone=COALESCE($3,zone),
      qr_token=CASE WHEN $4 THEN substr(md5(gen_random_uuid()::text),1,18) ELSE qr_token END WHERE id=$5 RETURNING *`,
  [label || null, Number(seats) || null, zone || null, !!regenerate, req.params.id]);
  if (!t) throw new HttpError(404, 'Table not found');
  res.json(t);
}));
app.delete('/api/tables/:id', auth('tables'), wrap(async (req, res) => {
  await q('DELETE FROM restaurant_tables WHERE id=$1', [req.params.id]);
  res.status(204).end();
}));

// ---------- Orders & billing ----------
// Prices and totals are always recomputed on the server from the database.
async function buildBill(client, body, settings) {
  const lines = Array.isArray(body.items) ? body.items : [];
  if (!lines.length) throw new HttpError(400, 'Order has no items');
  const ids = lines.map((l) => Number(l.id));
  const { rows } = await client.query('SELECT id, name, price::float AS price, available FROM menu_items WHERE id = ANY($1)', [ids]);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const items = lines.map((l) => {
    const m = byId[Number(l.id)];
    const qty = Math.max(1, Math.min(99, parseInt(l.qty, 10) || 1));
    if (!m) throw new HttpError(400, `Unknown menu item ${l.id}`);
    if (!m.available) throw new HttpError(400, `${m.name} is not available right now`);
    return { id: m.id, name: m.name, unit_price: m.price, qty, line_total: round2(m.price * qty), note: String(l.note || '').slice(0, 200) };
  });
  const type = body.table_token ? 'dine_in' : ['dine_in', 'takeaway', 'delivery'].includes(body.order_type) ? body.order_type : 'dine_in';
  const subtotal = round2(items.reduce((s, i) => s + i.line_total, 0));
  let discount = 0;
  if (body.discount_type === 'percent') discount = round2(subtotal * Math.min(100, Math.max(0, Number(body.discount_value) || 0)) / 100);
  else discount = round2(Math.min(subtotal, Math.max(0, Number(body.discount_value) || 0)));
  const taxable = subtotal - discount;
  const vat = round2(taxable * Number(settings.vat_percent || 0) / 100);
  const service_charge = type === 'dine_in' ? round2(taxable * Number(settings.service_charge_percent || 0) / 100) : 0;
  const delivery_fee = type === 'delivery' ? Number(settings.delivery_fee || 0) : 0;
  const total = round2(taxable + vat + service_charge + delivery_fee);
  return { items, type, subtotal, discount, vat, service_charge, delivery_fee, total };
}

app.post('/api/orders/quote', wrap(async (req, res) => {
  // customers can't give themselves a discount
  const { discount_type, discount_value, ...body } = req.body;
  res.json(await buildBill(pool, body, await getSettings()));
}));

async function placeOrder(req, res, source) {
  const settings = await getSettings();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const b = { ...req.body };
    if (source !== 'pos') { delete b.discount_type; delete b.discount_value; }
    let tableId = null;
    if (b.table_token) {
      const { rows: [t] } = await client.query('SELECT id FROM restaurant_tables WHERE qr_token=$1', [String(b.table_token)]);
      if (!t) throw new HttpError(400, 'This table QR code is no longer valid. Please ask the staff.');
      tableId = t.id; source = 'qr';
    } else if (source === 'pos' && b.table_id) tableId = Number(b.table_id);
    const bill = await buildBill(client, b, settings);
    const phone = cleanPhone(b.customer_phone);
    let method;
    if (source === 'pos') method = b.payment_method || 'cash';
    else method = b.payment_method === 'bkash' ? 'bkash' : 'cod';
    if (!['cash', 'bkash', 'nagad', 'rocket', 'card', 'cod'].includes(method)) throw new HttpError(400, 'Invalid payment method');
    if (source === 'online') {
      if (!b.customer_name || !phone) throw new HttpError(400, 'Name and phone are required');
      if (bill.type === 'delivery' && !b.address) throw new HttpError(400, 'Delivery address is required');
    }
    if (phone && source !== 'pos' && !BD_PHONE.test(phone)) throw new HttpError(400, 'Enter a valid Bangladeshi mobile number (01XXXXXXXXX)');
    let paid = 0; let change = 0; let paymentStatus = 'unpaid';
    if (source === 'pos' && b.mark_paid !== false) {
      paid = round2(Number(b.paid_amount) || bill.total);
      if (paid < bill.total) throw new HttpError(400, `Paid amount is less than total (${bill.total})`);
      change = round2(paid - bill.total);
      paymentStatus = 'paid';
    }
    const { rows: [order] } = await client.query(
      `INSERT INTO orders(source,order_type,table_id,customer_name,customer_phone,address,note,subtotal,discount,vat,service_charge,
         delivery_fee,total,payment_method,payment_status,paid_amount,change_amount,status,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [source, bill.type, bill.type === 'dine_in' ? tableId : null, b.customer_name || '', phone,
        bill.type === 'delivery' ? b.address || '' : '', String(b.note || '').slice(0, 500), bill.subtotal, bill.discount, bill.vat, bill.service_charge,
        bill.delivery_fee, bill.total, method, paymentStatus, paid, change, source === 'pos' ? 'preparing' : 'pending', req.staff?.id || null]);
    if (source === 'pos') await client.query('UPDATE orders SET started_at=now() WHERE id=$1', [order.id]);
    for (const i of bill.items) {
      await client.query('INSERT INTO order_items(order_id,menu_item_id,name,unit_price,qty,line_total,note) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [order.id, i.id, i.name, i.unit_price, i.qty, i.line_total, i.note]);
    }
    await client.query('COMMIT');
    res.status(201).json(await loadOrder(order.id, { withKey: true }));
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
app.post('/api/orders', wrap((req, res) => placeOrder(req, res, 'online')));
app.post('/api/pos/orders', auth('pos'), wrap((req, res) => placeOrder(req, res, 'pos')));

async function loadOrder(id, { withKey = false } = {}) {
  const { rows: [o] } = await q(`SELECT o.*, t.label AS table_label, s.name AS served_by FROM orders o
    LEFT JOIN restaurant_tables t ON t.id=o.table_id LEFT JOIN staff s ON s.id=o.created_by WHERE o.id=$1`, [Number(id) || 0]);
  if (!o) return null;
  const { rows: items } = await q('SELECT * FROM order_items WHERE order_id=$1 ORDER BY id', [o.id]);
  const { rows: pays } = await q("SELECT provider, mode, trx_id, amount::float AS amount, status, updated_at FROM payments WHERE order_id=$1 AND status='completed'", [o.id]);
  if (!withKey) delete o.public_key;
  return normalize({ ...o, items, payments: pays });
}
function normalize(o) {
  for (const k of ['subtotal', 'discount', 'vat', 'service_charge', 'delivery_fee', 'total', 'paid_amount', 'change_amount']) o[k] = Number(o[k]);
  if (o.items) o.items = o.items.map((i) => ({ ...i, unit_price: Number(i.unit_price), line_total: Number(i.line_total) }));
  return o;
}

// Customer tracking: order number + (the key returned when ordering, or the phone used)
async function findCustomerOrder(orderNo, { key, phone }) {
  const { rows: [o] } = await q('SELECT id, customer_phone, public_key FROM orders WHERE order_no=$1', [String(orderNo).toUpperCase()]);
  if (!o) return null;
  const okKey = key && key.length === o.public_key.length && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(o.public_key));
  const p = String(phone || '').replace(/\D/g, '').slice(-10);
  const okPhone = p.length === 10 && o.customer_phone.replace(/\D/g, '').slice(-10) === p;
  return okKey || okPhone ? o : null;
}
app.get('/api/orders/track/:orderNo', wrap(async (req, res) => {
  const o = await findCustomerOrder(req.params.orderNo, { key: String(req.query.key || ''), phone: req.query.phone });
  if (!o) throw new HttpError(404, 'Order not found');
  const full = await loadOrder(o.id);
  delete full.served_by;
  res.json(full);
}));

app.get('/api/orders', auth('orders', 'dashboard', 'pos'), wrap(async (req, res) => {
  const params = []; const where = [];
  if (req.query.status === 'active') where.push(`o.status NOT IN ('completed','cancelled')`);
  else if (req.query.status) { params.push(req.query.status); where.push(`o.status=$${params.length}`); }
  if (req.query.date) { params.push(req.query.date); where.push(`o.created_at::date=$${params.length}::date`); }
  if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`(o.order_no ILIKE $${params.length} OR o.customer_name ILIKE $${params.length} OR o.customer_phone ILIKE $${params.length})`); }
  const { rows } = await q(`SELECT o.*, t.label AS table_label, s.name AS served_by,
      (SELECT json_agg(json_build_object('name',i.name,'qty',i.qty) ORDER BY i.id) FROM order_items i WHERE i.order_id=o.id) AS items
    FROM orders o LEFT JOIN restaurant_tables t ON t.id=o.table_id LEFT JOIN staff s ON s.id=o.created_by
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.created_at DESC LIMIT 200`, params);
  res.json(rows.map((o) => { delete o.public_key; return normalize(o); }));
}));
app.get('/api/orders/:id', auth('orders', 'pos'), wrap(async (req, res) => {
  const o = await loadOrder(req.params.id);
  if (!o) throw new HttpError(404, 'Order not found');
  res.json(o);
}));
app.patch('/api/orders/:id', auth('orders', 'pos', 'dashboard'), wrap(async (req, res) => {
  const { status, payment_status, payment_method, paid_amount } = req.body;
  const sets = ['updated_at=now()']; const params = [];
  if (status) { params.push(status); sets.push(`status=$${params.length}`); }
  if (payment_status) { params.push(payment_status); sets.push(`payment_status=$${params.length}`); }
  if (payment_method) { params.push(payment_method); sets.push(`payment_method=$${params.length}`); }
  if (payment_status === 'paid') {
    params.push(Number(paid_amount) || null);
    sets.push(`paid_amount=COALESCE($${params.length}, total)`, `change_amount=GREATEST(COALESCE($${params.length}, total)-total,0)`);
  }
  params.push(req.params.id);
  const r = await q(`UPDATE orders SET ${sets.join(',')} WHERE id=$${params.length}`, params);
  if (!r.rowCount) throw new HttpError(404, 'Order not found');
  if (status) await stampKitchen(req.params.id, status);
  res.json(await loadOrder(req.params.id));
}));

// Stamp kitchen times when an order changes stage (used by the kitchen screen and its cook-time average)
async function stampKitchen(id, status) {
  if (status === 'preparing') await q('UPDATE orders SET started_at=COALESCE(started_at, now()), ready_at=NULL WHERE id=$1', [id]);
  else if (status === 'ready') await q('UPDATE orders SET started_at=COALESCE(started_at, now()), ready_at=now() WHERE id=$1', [id]);
  else if (status === 'pending') await q('UPDATE orders SET started_at=NULL, ready_at=NULL WHERE id=$1', [id]);
}

// ---------- Kitchen display ----------
app.get('/api/kitchen', auth('kitchen'), wrap(async (req, res) => {
  const { rows: orders } = await q(`SELECT o.id, o.order_no, o.source, o.order_type, o.status, o.customer_name, o.note, o.payment_method,
      o.payment_status, o.created_at, o.started_at, o.ready_at, t.label AS table_label,
      (SELECT json_agg(json_build_object('id',i.id,'name',i.name,'qty',i.qty,'note',i.note,'done',i.done) ORDER BY i.id)
         FROM order_items i WHERE i.order_id=o.id) AS items
    FROM orders o LEFT JOIN restaurant_tables t ON t.id=o.table_id
    WHERE o.status IN ('pending','preparing','ready') AND o.created_at > now() - interval '1 day'
    ORDER BY o.created_at`);
  const { rows: [avg] } = await q(`SELECT round(avg(extract(epoch FROM ready_at - created_at)) / 60)::int AS minutes, count(*)::int AS n
    FROM orders WHERE ready_at IS NOT NULL AND created_at::date = current_date`);
  res.json({ server_time: new Date().toISOString(), orders, avg_cook_minutes: avg.minutes, done_today: avg.n });
}));
app.post('/api/kitchen/orders/:id/status', auth('kitchen'), wrap(async (req, res) => {
  const status = String(req.body.status || '');
  if (!['pending', 'preparing', 'ready', 'served'].includes(status)) throw new HttpError(400, 'Invalid status');
  const r = await q("UPDATE orders SET status=$1, updated_at=now() WHERE id=$2 AND status NOT IN ('completed','cancelled')", [status, req.params.id]);
  if (!r.rowCount) throw new HttpError(404, 'Order not found or already closed');
  await stampKitchen(req.params.id, status);
  if (status === 'ready') await q('UPDATE order_items SET done=TRUE WHERE order_id=$1', [req.params.id]);
  res.json({ ok: true });
}));
app.post('/api/kitchen/items/:id', auth('kitchen'), wrap(async (req, res) => {
  const r = await q('UPDATE order_items SET done=$1 WHERE id=$2', [!!req.body.done, req.params.id]);
  if (!r.rowCount) throw new HttpError(404, 'Item not found');
  res.json({ ok: true });
}));
// Cooks can mark a dish sold out (hidden from website and POS) or back in stock
app.get('/api/kitchen/menu', auth('kitchen'), wrap(async (req, res) => {
  const { rows } = await q(`SELECT m.id, m.name, m.name_bn, m.available, c.name AS category FROM menu_items m
    JOIN categories c ON c.id=m.category_id ORDER BY c.sort, m.name`);
  res.json(rows);
}));
app.post('/api/kitchen/menu/:id', auth('kitchen', 'menu'), wrap(async (req, res) => {
  const { rows: [m] } = await q('UPDATE menu_items SET available=$1 WHERE id=$2 RETURNING id, name, available', [!!req.body.available, req.params.id]);
  if (!m) throw new HttpError(404, 'Item not found');
  res.json(m);
}));

// ---------- Online payment: bKash ----------
async function siteBase(req) {
  const s = await getSettings();
  return (s.public_url || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
}
app.post('/api/payments/bkash/create', wrap(async (req, res) => {
  const o = await findCustomerOrder(req.body.order_no || '', { key: String(req.body.key || '') });
  if (!o) throw new HttpError(404, 'Order not found');
  const { rows: [order] } = await q('SELECT * FROM orders WHERE id=$1', [o.id]);
  if (order.payment_status === 'paid') throw new HttpError(400, 'This order is already paid');
  if (order.status === 'cancelled') throw new HttpError(400, 'This order was cancelled');
  const base = await siteBase(req);
  try {
    const p = await bkash.createPayment({
      amount: Number(order.total), invoice: order.order_no, payerReference: order.customer_phone || order.order_no,
      callbackURL: `${base}/api/payments/bkash/callback`,
    });
    await q('INSERT INTO payments(order_id,provider,mode,payment_id,amount,raw) VALUES($1,$2,$3,$4,$5,$6)',
      [order.id, 'bkash', bkash.mode(), p.paymentID, order.total, p.raw]);
    res.json({ url: p.url, mode: bkash.mode() });
  } catch (e) {
    console.error('bKash create failed:', e.message);
    throw new HttpError(502, 'bKash is not reachable right now. Please pay at the counter or try again.');
  }
}));
// bKash sends the customer's browser here after payment
app.get('/api/payments/bkash/callback', wrap(async (req, res) => {
  const { paymentID, status } = req.query;
  const { rows: [p] } = await q(`SELECT p.*, o.order_no, o.public_key, t.qr_token FROM payments p JOIN orders o ON o.id=p.order_id
    LEFT JOIN restaurant_tables t ON t.id=o.table_id AND o.source='qr' WHERE p.payment_id=$1`, [String(paymentID || '')]);
  if (!p) return res.redirect('/?pay=failed');
  const back = (result) => {
    const qs = new URLSearchParams({ order: p.order_no, key: p.public_key, pay: result });
    if (p.qr_token) qs.set('table', p.qr_token);
    res.redirect(`/?${qs}`);
  };
  if (p.status === 'completed') return back('success');
  if (status !== 'success') {
    await q('UPDATE payments SET status=$1, updated_at=now() WHERE id=$2', [status === 'cancel' ? 'cancelled' : 'failed', p.id]);
    return back(status === 'cancel' ? 'cancelled' : 'failed');
  }
  let result;
  try { result = await bkash.executePayment(p.payment_id); } catch (e) { result = { ok: false, raw: { error: e.message } }; }
  if (!result.ok) {
    await q("UPDATE payments SET status='failed', raw=$1, updated_at=now() WHERE id=$2", [result.raw, p.id]);
    return back('failed');
  }
  await q("UPDATE payments SET status='completed', trx_id=$1, raw=$2, updated_at=now() WHERE id=$3", [result.trxID, result.raw, p.id]);
  await q(`UPDATE orders SET payment_status='paid', payment_method='bkash', paid_amount=total, change_amount=0, updated_at=now()
    WHERE id=$1`, [p.order_id]);
  back('success');
}));

// ---------- Reservations ----------
app.post('/api/reservations', wrap(async (req, res) => {
  const { name, phone, date, time, guests, occasion, note } = req.body;
  if (!name || !phone || !date || !time || !guests) throw new HttpError(400, 'Please fill in name, phone, date, time and guests');
  if (new Date(`${date}T${time}`) < new Date(Date.now() - 60000)) throw new HttpError(400, 'Please choose a future date and time');
  const { rows } = await q(`INSERT INTO reservations(name,phone,date,time,guests,occasion,note) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [name, phone, date, time, guests, occasion || '', note || '']);
  res.status(201).json(rows[0]);
}));
app.get('/api/reservations', auth('reservations'), wrap(async (req, res) => {
  const { rows } = await q(`SELECT *, to_char(date,'YYYY-MM-DD') AS date, to_char(time,'HH24:MI') AS time
    FROM reservations WHERE date >= current_date - 1 ORDER BY date, time`);
  res.json(rows);
}));
app.patch('/api/reservations/:id', auth('reservations'), wrap(async (req, res) => {
  const { rows } = await q('UPDATE reservations SET status=$1 WHERE id=$2 RETURNING *', [req.body.status, req.params.id]);
  res.json(rows[0]);
}));

// ---------- Dashboard stats ----------
app.get('/api/stats', auth('dashboard'), wrap(async (req, res) => {
  const today = await q(`SELECT count(*)::int AS orders, COALESCE(sum(total) FILTER (WHERE payment_status='paid'),0)::float AS revenue,
      count(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::int AS active,
      COALESCE(avg(total),0)::float AS avg_ticket
    FROM orders WHERE created_at::date=current_date AND status<>'cancelled'`);
  const week = await q(`SELECT to_char(d,'Dy DD') AS day, COALESCE(sum(o.total),0)::float AS revenue, count(o.id)::int AS orders
    FROM generate_series(current_date-6, current_date, '1 day') d
    LEFT JOIN orders o ON o.created_at::date=d AND o.status<>'cancelled' GROUP BY d ORDER BY d`);
  const top = await q(`SELECT i.name, sum(i.qty)::int AS qty, sum(i.line_total)::float AS revenue FROM order_items i
    JOIN orders o ON o.id=i.order_id WHERE o.created_at > now()-interval '30 days' AND o.status<>'cancelled'
    GROUP BY i.name ORDER BY qty DESC LIMIT 6`);
  const pay = await q(`SELECT payment_method AS method, COALESCE(sum(total),0)::float AS revenue FROM orders
    WHERE created_at > now()-interval '30 days' AND payment_status='paid' GROUP BY 1 ORDER BY 2 DESC`);
  const resv = await q(`SELECT count(*)::int AS n FROM reservations WHERE date=current_date AND status IN ('pending','confirmed')`);
  res.json({ today: { ...today.rows[0], reservations: resv.rows[0].n }, week: week.rows, top: top.rows, payments: pay.rows });
}));

// ---------- Errors ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err.status) return res.status(err.status).json({ error: err.type === 'entity.too.large' ? 'File is too large (max 5 MB)' : err.message });
  if (err.code === '23505') return res.status(400).json({ error: 'That name is already used' });
  if (err.code === '23514' || err.code === '22P02' || err.code === '23503') return res.status(400).json({ error: 'Invalid value in request' });
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

const port = Number(process.env.PORT) || 3000;
if (require.main === module) {
  app.listen(port, () => console.log(`FoodEat running → http://localhost:${port}  (Staff login: /admin.html, POS: /pos.html) · bKash: ${bkash.mode()}`));
}
module.exports = app;
