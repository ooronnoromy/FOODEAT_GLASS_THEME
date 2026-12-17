// Prepare PostgreSQL for deployment: seed an empty FoodEat database once,
// then use the non-destructive migration on every subsequent deployment.
require('dotenv').config();
const { spawnSync } = require('child_process');
const { createPool } = require('../lib/db');

async function main() {
  const pool = createPool();
  let hasFoodEatTables;
  try {
    const { rows } = await pool.query(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[])
      ) AS initialized`, [[
      'settings', 'staff', 'categories', 'menu_items', 'restaurant_tables',
      'orders', 'order_items', 'payments', 'reservations',
    ]]);
    hasFoodEatTables = rows[0].initialized;
  } finally {
    await pool.end();
  }

  const script = hasFoodEatTables ? 'migrate.js' : 'seed.js';
  if (!hasFoodEatTables && !/^\d{4,8}$/.test(process.env.ADMIN_PIN || '')) {
    throw new Error('Set ADMIN_PIN to a unique 4–8 digit value before initializing the production database.');
  }
  console.log(hasFoodEatTables
    ? 'FoodEat tables found; applying safe database migrations.'
    : 'Empty PostgreSQL database found; creating the FoodEat schema and initial data.');
  const result = spawnSync(process.execPath, [require('path').join(__dirname, script)], {
    stdio: 'inherit',
    env: { ...process.env, DB_DEPLOY_MODE: 'production' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

main().catch((error) => {
  console.error('Database preparation failed:', error.message);
  process.exit(1);
});
