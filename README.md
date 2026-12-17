# FoodEat — Bangladeshi Restaurant Website + POS

A full restaurant system: a glass-style public website (based on the supplied design), online ordering,
**QR-code ordering at the table with bKash payment**, table reservations, a **POS billing screen with receipt printing**,
and a **staff panel with per-person PINs and page permissions**.
Built with **Node.js + Express + PostgreSQL** and **GSAP** animations, with no build step.

## Features

**Customer website** (`/`)
- Hero, *Top List*, feature section and *Our Services*, following the reference design (frosted glass, blurred warm background)
- 30 Bangladeshi dishes in 9 categories (Kacchi, Morog Polao, Shorshe Ilish, Kala Bhuna, Fuchka, Mishti Doi, Borhani…)
- **Click a dish picture to add it to the cart**, with a "fly to cart" animation
- Category chips, search (English or বাংলা), veg / not-spicy filters, sorting
- Cart drawer: delivery / pickup / dine-in, live VAT, service charge and delivery fee from the server
- Checkout with a BD mobile number check (01XXXXXXXXX)
- Pay at the counter / on delivery, or **pay now with bKash** (see *bKash payments* below)
- Live order status (Received → Cooking → Ready → Served → Done) and printable receipt; **order tracking** by order number

**Table QR ordering**
- Every table has its own QR code (Staff panel → *Tables & QR*). Print the cards (A4, 4 per page) and stick them on the tables.
- A guest scans with the phone camera → the website opens in *table mode*: “Welcome to Table T3”, no address needed, name/phone optional
- The order arrives in the staff panel marked **QR table** with the table number, with a sound alert
- Guest pays now with bKash or at the table; they can see their order status update on their phone
- *New code* makes a fresh QR for a table (old stickers stop working), e.g. if a card is copied
- Table reservation form
- **English ⇄ বাংলা** toggle (including Bangla digits) and **dark mode**
- Responsive on mobile and tablet; respects `prefers-reduced-motion`

**Kitchen display screen** (`/kitchen.html`, needs the *Kitchen screen* permission)
- Put it on a TV, monitor or tablet in the kitchen. Dark theme, big text, large touch buttons, full-screen button.
- Three columns: **New → Cooking → Ready to serve**. Website, table-QR and POS orders all appear here within 5 seconds,
  with a chime and a flashing ticket.
- Each ticket shows the table (or Takeaway / Delivery), order number, every dish with quantity and notes (“» less spicy”),
  the order note, and whether an online bKash payment is still pending.
- A running timer turns the ticket **amber** after 10 minutes and **red** after 20 (change both in *Settings*).
  Ready plates count how long they have waited for a waiter.
- Tap a dish to tick it off. *▶ Start cooking* → *✔ Ready* → *🍽 Served — clear*; ↩ moves a ticket back one step.
- **All-day**: total of each dish still to cook across all open orders (for example “Kacchi Biryani: 6”).
- **Sold out**: tick a dish when it runs out. It disappears from the website, QR menu and POS until it is unticked.
- Header shows average cook time today (order received → ready) and how many orders were finished.
- Cooks can only change cooking stages and sold-out status, never prices, payments or bills.
- Browsers only play sound after someone touches the screen once, so tap the screen after opening it.

**Staff logins & permissions**
- The public website never asks for a PIN. Everything for staff starts at `/admin.html` (or `/pos.html`) with a PIN pad.
- Each person has their **own PIN** (4–8 digits, stored as a scrypt hash, never in plain text).
- **Admin** role: every page. **Staff** role: only the pages the admin ticks: Dashboard, POS, Kitchen screen, Orders, Reservations, Menu, Tables & QR, Settings.
  Only admins manage staff accounts.
- Pages a person may not open are hidden, and the server refuses them too. Someone opening a page they don't have
  sees “You don't have access” and links to their own pages.
- Block an account with one switch (their PIN stops working at once); bills record who made them (“Served by”).
- 5 wrong PINs in a row → that device waits 60 seconds. You can't remove the last admin or your own admin access.

**POS / Billing** (`/pos.html`, needs the *POS* permission)
- Tap item pictures to build a bill; per-item notes; quantity stepper
- Dine-in (table picker that shows occupied tables), takeaway or delivery
- Discount as ৳ or %, VAT and service charge (dine-in only), delivery fee
- Cash / bKash / Nagad / Card; cash received with quick-amount buttons and automatic **change**
- **Charge & Print Bill** prints an 80 mm thermal-style tax invoice with BIN and barcode
- **KOT only**: send a kitchen order ticket now and collect payment later
- Hold and recall bills; shortcuts **F2** (search), **F9** (charge), **Esc**

**Staff panel** (`/admin.html`, each tab needs its permission)
- Today's revenue, orders, active kitchen orders, average ticket, today's bookings
- 7-day sales chart, payment-method mix, best sellers
- Live orders with one-click status flow (pending → preparing → ready → served → completed)
- Alert with sound when a new online order arrives (checks every 15 s)
- Orders: search and filter by date or status, mark paid, reprint the bill or KOT, **CSV export**
- Reservations: confirm, seat or cancel
- Menu management: add, edit, delete, availability toggle, bestseller flag, **photo upload (JPG, JPEG, PNG, up to 5 MB)**:
  click or drag a photo. It is resized in the browser to 1200 px, checked on the server (real JPG/PNG only), and saved in `public/uploads/`.
  Pasting an image link still works too.
- Tables & QR: add, edit or delete tables, print one card or all cards, make a new code
- Staff: add people, choose admin or staff, tick their pages, change their PIN, block or delete
- Settings: name, address, phone, BIN, VAT %, service charge %, delivery fee, receipt footer

## Setup

Requirements: Node.js 18+ and PostgreSQL 13+.

```bash
# 1. Create a database user and database (adjust user and password as you like)
sudo -u postgres psql -c "CREATE USER restaurant WITH PASSWORD 'restaurant';"
sudo -u postgres createdb -O restaurant foodeat

# 2. Configure
cp .env.example .env        # then edit DATABASE_URL and ADMIN_PIN

# 3. Install, create the tables and load the menu plus demo data
npm install
npm run db:setup

# 4. Run
npm start                   # http://localhost:3000
```

- Website: http://localhost:3000
- Staff login: http://localhost:3000/admin.html
- POS: http://localhost:3000/pos.html
- Kitchen screen: http://localhost:3000/kitchen.html

## Deploying to Railway

Railway detects this Node.js app from `package.json` and runs `npm start`. The server listens on Railway's `PORT`; `/healthz` checks the app and its PostgreSQL connection. The `prestart` script prepares the database automatically: it creates the schema and menu on a new database, then applies safe migrations on later starts. Production initialization requires `ADMIN_PIN` and does not create fake orders or demo staff.

1. Push this project to a GitHub repository, then create a Railway project and deploy that repository as a service. Set the app service root directory to `/` (the repository root) if Railway asks.
2. Add a Railway PostgreSQL service. In the app service's Variables, add references to the Postgres service's `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGHOST`, and `PGPORT` as `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, and `POSTGRES_PORT`. Use Railway's `{}` variable picker and choose the matching variable from your Postgres service. The app also accepts a single `DATABASE_URL` reference instead. Use Railway's private/internal variables for services in the same project. If connecting through a public endpoint that requires TLS, also set `PGSSLMODE=require`.
3. Set `ADMIN_PIN` to a unique 4–8 digit PIN and `SESSION_SECRET` to a long random value in the app service Variables. Optionally add bKash credentials. Keep `.env` out of Git; never put production credentials in the repository. Railway supplies `PORT`; do not hard-code it.
4. Set the app service healthcheck path to `/healthz`. Keep its start command as `npm start` so the `prestart` database setup runs, then deploy. You do not need to configure a separate database pre-deploy command. On an empty database the first start creates the FoodEat tables and menu; existing FoodEat databases are migrated without dropping data. Check deployment logs for `Database is up to date` or the initial seeding message.
5. Generate a Railway domain for the app. The public site uses the domain root; `/admin.html`, `/pos.html`, and `/kitchen.html` are the staff screens. In the staff panel, create staff accounts and set your restaurant details. The bKash simulator is not a real payment method; configure and test merchant credentials before accepting real online payments.

If the service fails its healthcheck, confirm that the app variables reference the Postgres service in the same Railway environment and that the database service is running. The app accepts either one `DATABASE_URL` or all five `POSTGRES_*` variables. The healthcheck returns an error until PostgreSQL is reachable.

Railway's container filesystem is temporary. To keep menu photos uploaded through the admin panel across deploys, attach a Railway Volume to `/data` and set `UPLOAD_DIR=/data/uploads`. Back up the PostgreSQL database separately. A single app replica is expected when using local volume storage.

Demo accounts created by `db:setup`:

| Name | Role | PIN | Pages |
|---|---|---|---|
| Owner | Admin | `ADMIN_PIN` from `.env` (default `**********`) | all |
| Rafiq (Cashier) | Staff | `**********` | POS, Orders |
| Shila (Manager) | Staff | `**********` | Dashboard, Orders, Reservations, Menu, Tables, Kitchen |
| Kamal (Chef) | Staff | `**********` | Kitchen screen |

**Before going live:** change the Owner PIN, and delete the demo staff or give them new PINs (Staff panel → Staff).

### Updating an existing installation
```bash
npm install
npm run db:migrate
```
`db:migrate` adds whatever the database is missing (staff, QR codes, payments, kitchen columns) and **keeps all your data**.
It is safe to run more than once. If there are no staff yet, it creates the admin “Owner” with `ADMIN_PIN`.

> `npm run db:setup` is different: it **drops and recreates** every table and loads demo data. Use it only for a fresh install or a clean demo.

### Table QR codes
1. Put the site online on a real address (for example `https://foodeat.com.bd`).
2. Staff panel → **Settings** → *Public website address* → enter that address. QR codes use it.
3. Staff panel → **Tables & QR** → *Print all QR cards*.

While the address is empty, QR codes point to whatever address you opened the staff panel on (for example `http://localhost:3000`),
which phones can't reach. Set the public address before printing.

### bKash payments
The site uses **bKash Tokenized Checkout**: the guest is sent to bKash's own payment page, approves with their bKash PIN there,
and bKash sends them back. The restaurant never sees the guest's PIN or wallet details.

- **Test mode (default):** with no bKash keys in `.env`, “Pay with bKash” opens a clearly marked *Payment simulator*
  (no money). Use it to try the whole flow. **Don't take real orders in test mode**: anyone can mark a test payment as paid.
- **Real payments:** get a bKash merchant account with *Tokenized Checkout* from bKash, then add to `.env`:
  `BKASH_MODE=sandbox` (bKash's test system) or `live`, plus `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD`.
  Restart the server. Settings shows which mode is active.
- bKash must be able to reach your site, so the public address must be a real `https://` address (bKash requires HTTPS).
- The callback is `https://<your-site>/api/payments/bkash/callback`. Each payment is stored in the `payments` table with bKash's
  transaction ID (TrxID), which also prints on the receipt.

The bKash connection is written to bKash's published API (token grant → create → execute), but it has **not** been run against
bKash's servers here, because that needs your merchant keys. Test it in `sandbox` mode before going `live`.

### Printing receipts
Receipts use `@page { size: 80mm }`, so they print directly on common 80 mm thermal printers
(Xprinter, Rongta, Epson TM series). In the browser print dialog choose the thermal printer and set margins to *None*.
For silent one-click printing at the counter, start Chrome with `--kiosk-printing`.

## Project structure

```
server.js            Express API (staff & permissions, menu & uploads, tables & QR, orders/billing, bKash, reservations, stats, settings)
db/schema.sql        PostgreSQL tables
db/seed.js           Creates the schema and loads the menu, tables, settings and demo orders
lib/pin.js           PIN hashing + list of page permissions
lib/bkash.js         bKash Tokenized Checkout (and the test simulator)
public/index.html    Customer website (+ table QR mode) public/js/site.js
public/pay-demo.html bKash test-mode payment simulator
public/kitchen.html  Kitchen display screen   public/js/kitchen.js
db/migrate.js        Safe upgrade of an existing database (no data loss)
public/js/auth.js    Staff PIN login + page permissions
public/pos.html      POS billing screen      public/js/pos.js
public/admin.html    Admin dashboard         public/js/admin.js
public/js/common.js  API helper, receipt/KOT builder, upload, language and theme
public/uploads/      Menu photos uploaded from the staff panel
public/css/style.css Glassmorphism theme + print styles
public/img/menu/     Dish photos (Unsplash, see CREDITS.txt)
```

## Notes
- All prices and totals are **recalculated on the server** from the database, so a customer cannot change prices in the browser.
- Dish photos come from Unsplash under the Unsplash License. Some are close stand-ins (for example the Fuchka and Borhani photos), so swap in photos of your own dishes from the admin *Menu* page.
- Online payment is bKash only. Nagad, cards and cash are taken by staff and recorded in the POS or with *Mark paid*.
- Uploaded photos live in `public/uploads/`. Back this folder up together with the database.
