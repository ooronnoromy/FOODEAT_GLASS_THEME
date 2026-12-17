-- FoodEat Restaurant — PostgreSQL schema
DROP TABLE IF EXISTS payments, order_items, orders, reservations, menu_items, categories, restaurant_tables, staff, settings CASCADE;
DROP SEQUENCE IF EXISTS order_no_seq;

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Staff accounts. role 'admin' can open every page; 'staff' only the pages in permissions.
-- PINs are stored as scrypt hashes (salt:hash), never in plain text.
CREATE TABLE staff (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')),
  pin_hash    TEXT NOT NULL,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  last_login  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE categories (
  id      SERIAL PRIMARY KEY,
  slug    TEXT UNIQUE NOT NULL,
  name    TEXT NOT NULL,
  name_bn TEXT NOT NULL,
  icon    TEXT NOT NULL DEFAULT '🍽️',
  sort    INT  NOT NULL DEFAULT 0
);

CREATE TABLE menu_items (
  id          SERIAL PRIMARY KEY,
  category_id INT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  name        TEXT NOT NULL,
  name_bn     TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price       NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  image       TEXT NOT NULL DEFAULT '',
  rating      NUMERIC(2,1) NOT NULL DEFAULT 4.5,
  spicy       SMALLINT NOT NULL DEFAULT 0 CHECK (spicy BETWEEN 0 AND 3),
  is_veg      BOOLEAN NOT NULL DEFAULT FALSE,
  popular     BOOLEAN NOT NULL DEFAULT FALSE,
  available   BOOLEAN NOT NULL DEFAULT TRUE,
  prep_minutes INT NOT NULL DEFAULT 15,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON menu_items (category_id);

CREATE TABLE restaurant_tables (
  id     SERIAL PRIMARY KEY,
  label  TEXT UNIQUE NOT NULL,
  seats  INT NOT NULL DEFAULT 4,
  zone   TEXT NOT NULL DEFAULT 'Main Hall',
  -- secret code printed in the table's QR; regenerate it to invalidate old QR stickers
  qr_token TEXT UNIQUE NOT NULL DEFAULT substr(md5(gen_random_uuid()::text), 1, 18)
);

CREATE SEQUENCE order_no_seq START 1001;

CREATE TABLE orders (
  id             SERIAL PRIMARY KEY,
  order_no       TEXT UNIQUE NOT NULL DEFAULT ('FE-' || nextval('order_no_seq')),
  source         TEXT NOT NULL DEFAULT 'pos'      CHECK (source IN ('pos','online','qr')),
  public_key     TEXT NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''), -- lets the customer track / pay their own order
  created_by     INT REFERENCES staff(id) ON DELETE SET NULL,
  order_type     TEXT NOT NULL DEFAULT 'dine_in'  CHECK (order_type IN ('dine_in','takeaway','delivery')),
  table_id       INT REFERENCES restaurant_tables(id) ON DELETE SET NULL,
  customer_name  TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  address        TEXT NOT NULL DEFAULT '',
  note           TEXT NOT NULL DEFAULT '',
  subtotal       NUMERIC(12,2) NOT NULL,
  discount       NUMERIC(12,2) NOT NULL DEFAULT 0,
  vat            NUMERIC(12,2) NOT NULL DEFAULT 0,
  service_charge NUMERIC(12,2) NOT NULL DEFAULT 0,
  delivery_fee   NUMERIC(12,2) NOT NULL DEFAULT 0,
  total          NUMERIC(12,2) NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','bkash','nagad','rocket','card','cod')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','refunded')),
  paid_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
  change_amount  NUMERIC(12,2) NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','preparing','ready','served','completed','cancelled')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at     TIMESTAMPTZ,              -- kitchen started cooking
  ready_at       TIMESTAMPTZ               -- kitchen marked it ready
);
CREATE INDEX ON orders (created_at);
CREATE INDEX ON orders (status);

CREATE TABLE order_items (
  id           SERIAL PRIMARY KEY,
  order_id     INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INT REFERENCES menu_items(id) ON DELETE SET NULL,
  name         TEXT NOT NULL,
  unit_price   NUMERIC(10,2) NOT NULL,
  qty          INT NOT NULL CHECK (qty > 0),
  line_total   NUMERIC(12,2) NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  done         BOOLEAN NOT NULL DEFAULT FALSE  -- ticked off on the kitchen screen
);
CREATE INDEX ON order_items (order_id);

CREATE TABLE payments (
  id          SERIAL PRIMARY KEY,
  order_id    INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL DEFAULT 'bkash',
  mode        TEXT NOT NULL DEFAULT 'demo' CHECK (mode IN ('demo','sandbox','live')),
  payment_id  TEXT UNIQUE NOT NULL,       -- bKash paymentID
  trx_id      TEXT,                       -- bKash transaction ID after success
  amount      NUMERIC(12,2) NOT NULL,
  status      TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','completed','failed','cancelled')),
  raw         JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON payments (order_id);

CREATE TABLE reservations (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  date       DATE NOT NULL,
  time       TIME NOT NULL,
  guests     INT  NOT NULL CHECK (guests BETWEEN 1 AND 50),
  occasion   TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','seated','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
