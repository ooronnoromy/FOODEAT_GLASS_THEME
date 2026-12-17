// Brings an existing FoodEat database up to date WITHOUT deleting any data.
// Safe to run any number of times. Usage: npm run db:migrate
require('dotenv').config();
const { Pool } = require('pg');
const { hashPin } = require('../lib/pin');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const steps = [
  // --- staff logins (version 2)
  `CREATE TABLE IF NOT EXISTS staff (
     id SERIAL PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
     role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')), pin_hash TEXT NOT NULL,
     permissions TEXT[] NOT NULL DEFAULT '{}', active BOOLEAN NOT NULL DEFAULT TRUE,
     last_login TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // --- table QR codes (version 2)
  `ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS qr_token TEXT NOT NULL DEFAULT substr(md5(gen_random_uuid()::text), 1, 18)`,
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'restaurant_tables_qr_token_key') THEN
       ALTER TABLE restaurant_tables ADD CONSTRAINT restaurant_tables_qr_token_key UNIQUE (qr_token);
     END IF; END $$`,
  // --- orders: QR source, customer key, who served, kitchen times
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS public_key TEXT NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', '')`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_by INT REFERENCES staff(id) ON DELETE SET NULL`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS ready_at TIMESTAMPTZ`,
  `ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_source_check`,
  `ALTER TABLE orders ADD CONSTRAINT orders_source_check CHECK (source IN ('pos','online','qr'))`,
  // --- kitchen tick-off per dish
  `ALTER TABLE order_items ADD COLUMN IF NOT EXISTS done BOOLEAN NOT NULL DEFAULT FALSE`,
  // --- online payments (version 2)
  `CREATE TABLE IF NOT EXISTS payments (
     id SERIAL PRIMARY KEY, order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
     provider TEXT NOT NULL DEFAULT 'bkash', mode TEXT NOT NULL DEFAULT 'demo' CHECK (mode IN ('demo','sandbox','live')),
     payment_id TEXT UNIQUE NOT NULL, trx_id TEXT, amount NUMERIC(12,2) NOT NULL,
     status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','completed','failed','cancelled')),
     raw JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS payments_order_id_idx ON payments (order_id)`,
  // --- new settings (existing values are kept)
  `INSERT INTO settings(key,value) VALUES ('public_url',''), ('kitchen_warn_minutes','10'), ('kitchen_late_minutes','20')
     ON CONFLICT (key) DO NOTHING`,
];

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const sql of steps) await client.query(sql);
    // First admin, if there is no staff yet (upgrading from version 1)
    const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM staff');
    if (!n) {
      await client.query("INSERT INTO staff(name,role,pin_hash) VALUES('Owner','admin',$1)", [hashPin(process.env.ADMIN_PIN || '1234')]);
      console.log('Created admin account "Owner" with ADMIN_PIN from .env.');
    }
    await client.query('COMMIT');
    console.log('Database is up to date. No data was deleted.');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}
main().catch((e) => { console.error('Migration failed, nothing was changed:', e.message); process.exit(1); });
