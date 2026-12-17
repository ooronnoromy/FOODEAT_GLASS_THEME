// Creates the schema and loads the Bangladeshi menu, tables, settings and demo orders.
// Usage: npm run db:setup
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createPool } = require('../lib/db');
const { hashPin } = require('../lib/pin');

const pool = createPool();

const settings = {
  restaurant_name: 'FoodEat',
  tagline: 'Authentic Bangladeshi Kitchen',
  address: 'House 12, Road 7, Dhanmondi, Dhaka 1205',
  phone: '+880 1700-000000',
  email: 'hello@foodeat.com.bd',
  bin: '000123456-0101',
  vat_percent: '5',
  service_charge_percent: '5',
  delivery_fee: '60',
  currency: '৳',
  receipt_footer: 'ধন্যবাদ! Thank you for dining with us.',
  open_hours: 'Sat–Thu 11:00 AM – 11:00 PM, Fri 2:00 PM – 11:30 PM',
  // Address customers reach the site on, used inside table QR codes (e.g. https://foodeat.com.bd).
  // Leave empty to use the address the admin page is opened on.
  public_url: '',
  // Kitchen screen: ticket turns amber / red after this many minutes
  kitchen_warn_minutes: '10',
  kitchen_late_minutes: '20',
};

// Production deploys create only the owner; local db:setup also creates demo staff.
const productionSeed = process.env.DB_DEPLOY_MODE === 'production';
const staff = [
  ['Owner', '', 'admin', process.env.ADMIN_PIN || '1234', []],
  ...(!productionSeed ? [
    ['Rafiq (Cashier)', '01711111111', 'staff', '1111', ['pos', 'orders']],
    ['Shila (Manager)', '01722222222', 'staff', '2222', ['dashboard', 'orders', 'reservations', 'menu', 'tables', 'kitchen']],
    ['Kamal (Chef)', '01744444444', 'staff', '5555', ['kitchen']],
  ] : []),
];

const categories = [
  ['biryani', 'Biryani & Polao', 'বিরিয়ানি ও পোলাও', '🍛'],
  ['curry', 'Bhuna & Curry', 'ভুনা ও তরকারি', '🍲'],
  ['fish', 'Fish (Maach)', 'মাছ', '🐟'],
  ['rice-bread', 'Rice, Bread & Dal', 'ভাত, রুটি ও ডাল', '🍚'],
  ['street', 'Street Food', 'স্ট্রিট ফুড', '🥟'],
  ['kebab', 'Kebab & Grill', 'কাবাব ও গ্রিল', '🍢'],
  ['chinese', 'Deshi Chinese', 'দেশি চাইনিজ', '🍜'],
  ['dessert', 'Mishti & Dessert', 'মিষ্টি ও ডেজার্ট', '🍮'],
  ['drinks', 'Drinks', 'পানীয়', '🥤'],
];

// [category, name, name_bn, description, price, image slug, rating, spicy, veg, popular, prep]
const items = [
  ['biryani', 'Kacchi Biryani (Mutton)', 'কাচ্চি বিরিয়ানি', 'Old Dhaka-style dum kacchi with tender mutton, aloo, and aromatic kalijira rice', 420, 'kacchi', 4.9, 1, false, true, 25],
  ['biryani', 'Morog Polao', 'মোরগ পোলাও', 'Wedding-style chicken polao cooked in ghee with whole spices', 320, 'morog-polao', 4.7, 1, false, true, 20],
  ['biryani', 'Beef Tehari', 'বিফ তেহারি', 'Mustard-oil beef tehari with green chilli, Old Dhaka classic', 260, 'tehari', 4.6, 2, false, false, 20],
  ['biryani', 'Bhuna Khichuri', 'ভুনা খিচুড়ি', 'Rainy-day khichuri with moong dal, served with egg bhuna', 220, 'khichuri', 4.5, 1, false, false, 18],
  ['curry', 'Beef Kala Bhuna', 'গরুর কালা ভুনা', 'Chittagong-style slow-cooked dark beef bhuna', 360, 'beef-bhuna', 4.8, 2, false, true, 25],
  ['curry', 'Deshi Chicken Roast', 'দেশি মুরগির রোস্ট', 'Biye-barir rich, sweet-spiced chicken roast', 280, 'chicken-roast', 4.6, 1, false, false, 20],
  ['curry', 'Chingri Malai Curry', 'চিংড়ি মালাইকারি', 'Golda prawns in a silky coconut-milk gravy', 480, 'chingri', 4.8, 1, false, true, 22],
  ['curry', 'Haleem', 'হালিম', 'Slow-cooked lentil and beef stew with fried onion and lemon', 180, 'haleem', 4.5, 2, false, false, 10],
  ['fish', 'Ilish Bhaja', 'ইলিশ ভাজা', 'Padma hilsa, turmeric-fried in mustard oil (2 pcs)', 450, 'ilish', 4.9, 0, false, true, 15],
  ['fish', 'Shorshe Ilish', 'সর্ষে ইলিশ', 'Hilsa steamed in pungent mustard paste with green chilli', 520, 'shorshe-ilish', 4.9, 2, false, true, 20],
  ['fish', 'Rui Macher Jhol', 'রুই মাছের ঝোল', 'Light, home-style rohu curry with potato and tomato', 240, 'rui', 4.4, 1, false, false, 18],
  ['rice-bread', 'Steamed Rice', 'সাদা ভাত', 'Plate of steamed miniket rice', 40, 'plain-rice', 4.3, 0, true, false, 5],
  ['rice-bread', 'Bhorta Platter', 'ভর্তা প্লেটার', 'Aloo, begun, shutki and tomato bhorta — four mashes', 160, 'bhorta', 4.7, 2, true, false, 10],
  ['rice-bread', 'Mug Dal', 'মুগ ডাল', 'Roasted moong dal tempered with ghee and cumin', 90, 'dal', 4.4, 0, true, false, 8],
  ['rice-bread', 'Paratha', 'পরোটা', 'Flaky layered paratha (2 pcs)', 50, 'paratha', 4.5, 0, true, false, 8],
  ['rice-bread', 'Butter Naan', 'বাটার নান', 'Tandoor naan brushed with butter', 60, 'naan', 4.4, 0, true, false, 8],
  ['street', 'Fuchka', 'ফুচকা', 'Crispy shells with spiced chickpea, egg and tetul pani (8 pcs)', 100, 'fuchka', 4.8, 2, true, true, 8],
  ['street', 'Chotpoti', 'চটপটি', 'Tangy dabli peas with egg, onion and tamarind', 110, 'chotpoti', 4.6, 2, false, false, 8],
  ['street', 'Singara', 'সিঙ্গারা', 'Potato-filled flaky pastry (4 pcs)', 60, 'singara', 4.5, 1, true, false, 6],
  ['street', 'Beef Samosa', 'বিফ সমুচা', 'Crispy samosa with minced beef keema (4 pcs)', 80, 'samosa', 4.4, 1, false, false, 6],
  ['kebab', 'Beef Seekh Kebab', 'বিফ শিক কাবাব', 'Charcoal-grilled minced beef skewers (4 pcs)', 320, 'kebab', 4.7, 2, false, false, 18],
  ['kebab', 'Chicken Tikka', 'চিকেন টিক্কা', 'Yogurt-marinated tandoori chicken (6 pcs)', 290, 'chicken-tikka', 4.6, 1, false, false, 18],
  ['chinese', 'Deshi Chowmein', 'দেশি চাউমিন', 'Wok-tossed noodles with chicken, egg and vegetables', 220, 'noodles', 4.4, 1, false, false, 12],
  ['chinese', 'French Fries', 'ফ্রেঞ্চ ফ্রাই', 'Crispy russet fries with chilli-garlic dip', 120, 'fries', 4.3, 0, true, false, 8],
  ['dessert', 'Mishti Doi', 'মিষ্টি দই', 'Bogura-style sweet yogurt set in a clay pot', 90, 'mishti-doi', 4.9, 0, true, true, 2],
  ['dessert', 'Roshogolla', 'রসগোল্লা', 'Soft chhena balls in light syrup (4 pcs)', 80, 'roshogolla', 4.7, 0, true, false, 2],
  ['dessert', 'Shahi Firni', 'শাহী ফিরনি', 'Rice pudding with cardamom, pistachio and saffron', 100, 'firni', 4.6, 0, true, false, 2],
  ['drinks', 'Borhani', 'বোরহানি', 'Spiced yogurt drink — the perfect kacchi partner', 70, 'borhani', 4.8, 1, true, true, 2],
  ['drinks', 'Mango Lassi', 'আমের লাচ্ছি', 'Chilled yogurt shake with Rajshahi mango', 120, 'lassi', 4.6, 0, true, false, 3],
  ['drinks', 'Dudh Cha', 'দুধ চা', 'Strong milk tea, tong-style', 30, 'tea', 4.5, 0, true, false, 3],
];

const tables = [
  ['T1', 2, 'Main Hall'], ['T2', 2, 'Main Hall'], ['T3', 4, 'Main Hall'], ['T4', 4, 'Main Hall'],
  ['T5', 4, 'Main Hall'], ['T6', 6, 'Main Hall'], ['F1', 4, 'Family Cabin'], ['F2', 6, 'Family Cabin'],
  ['F3', 8, 'Family Cabin'], ['R1', 4, 'Rooftop'], ['R2', 4, 'Rooftop'], ['R3', 10, 'Rooftop'],
];

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

    for (const [k, v] of Object.entries(settings)) {
      await client.query('INSERT INTO settings(key,value) VALUES($1,$2)', [k, v]);
    }
    for (const [name, phone, role, pin, perms] of staff) {
      await client.query('INSERT INTO staff(name,phone,role,pin_hash,permissions) VALUES($1,$2,$3,$4,$5)', [name, phone, role, hashPin(pin), perms]);
    }
    const catIds = {};
    for (const [i, [slug, name, bn, icon]] of categories.entries()) {
      const r = await client.query(
        'INSERT INTO categories(slug,name,name_bn,icon,sort) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [slug, name, bn, icon, i]);
      catIds[slug] = r.rows[0].id;
    }
    const itemIds = [];
    for (const [cat, name, bn, desc, price, img, rating, spicy, veg, popular, prep] of items) {
      const r = await client.query(
        `INSERT INTO menu_items(category_id,name,name_bn,description,price,image,rating,spicy,is_veg,popular,prep_minutes)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, name, price`,
        [catIds[cat], name, bn, desc, price, `/img/menu/${img}.jpg`, rating, spicy, veg, popular, prep]);
      itemIds.push(r.rows[0]);
    }
    for (const t of tables) {
      await client.query('INSERT INTO restaurant_tables(label,seats,zone) VALUES($1,$2,$3)', t);
    }

    // Keep fictional sales and reservations out of a production database.
    if (!productionSeed) {
    // Demo history: ~10 days of orders so the dashboard has something to show.
    const methods = ['cash', 'bkash', 'nagad', 'card'];
    const types = ['dine_in', 'dine_in', 'takeaway', 'delivery'];
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let day = 9; day >= 0; day--) {
      const count = 4 + Math.floor(rnd() * 6);
      for (let n = 0; n < count; n++) {
        const lines = [];
        const k = 1 + Math.floor(rnd() * 4);
        for (let j = 0; j < k; j++) {
          const it = itemIds[Math.floor(rnd() * itemIds.length)];
          const qty = 1 + Math.floor(rnd() * 3);
          lines.push({ id: it.id, name: it.name, price: Number(it.price), qty });
        }
        const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
        const type = types[Math.floor(rnd() * types.length)];
        const sc = type === 'dine_in' ? +(subtotal * 0.05).toFixed(2) : 0;
        const vat = +(subtotal * 0.05).toFixed(2);
        const fee = type === 'delivery' ? 60 : 0;
        const total = +(subtotal + sc + vat + fee).toFixed(2);
        const hour = 12 + Math.floor(rnd() * 10);
        const min = Math.floor(rnd() * 59);
        const ts = day === 0
          ? `now() - interval '${(count - n) * 35} minutes'`
          : `date_trunc('day', now()) - interval '${day} days' + interval '${hour} hours ${min} minutes'`;
        const done = day > 0 || n < count - 2;
        const o = await client.query(
          `INSERT INTO orders(source,order_type,table_id,customer_name,customer_phone,subtotal,vat,service_charge,delivery_fee,total,
             payment_method,payment_status,paid_amount,status,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, ${ts}, ${ts}) RETURNING id`,
          [type === 'delivery' ? 'online' : 'pos', type, type === 'dine_in' ? 1 + Math.floor(rnd() * 12) : null,
            ['Rahim', 'Karim', 'Nusrat', 'Tania', 'Arif', 'Sadia', 'Walk-in'][Math.floor(rnd() * 7)], '01700000000',
            subtotal, vat, sc, fee, total, methods[Math.floor(rnd() * 4)], done ? 'paid' : 'unpaid', done ? total : 0,
            done ? 'completed' : 'preparing']);
        await client.query(`UPDATE orders SET started_at = created_at + interval '2 minutes',
            ready_at = CASE WHEN status='completed' THEN created_at + make_interval(mins => 12 + (id % 13)) END WHERE id=$1`, [o.rows[0].id]);
        for (const l of lines) {
          await client.query(
            'INSERT INTO order_items(order_id,menu_item_id,name,unit_price,qty,line_total) VALUES($1,$2,$3,$4,$5,$6)',
            [o.rows[0].id, l.id, l.name, l.price, l.qty, l.price * l.qty]);
        }
      }
    }
    await client.query(
      `INSERT INTO reservations(name,phone,date,time,guests,occasion,status) VALUES
       ('Farhana Akter','01811111111', current_date + 1, '19:30', 6, 'Birthday', 'confirmed'),
       ('Mahmud Hasan','01922222222', current_date + 2, '13:00', 4, '', 'pending')`);
    }
    await client.query('COMMIT');
    console.log(`Seeded ${categories.length} categories, ${items.length} dishes and ${tables.length} tables${productionSeed ? '.' : ' plus demo orders.'}`);
    if (!productionSeed) console.log('Demo staff PINs: Owner uses ADMIN_PIN; Rafiq: 1111; Shila: 2222; Kamal: 5555. Change these in Admin → Staff.');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
