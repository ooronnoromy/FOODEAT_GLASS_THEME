const { Pool } = require('pg');

function createPool() {
  const db = process.env.POSTGRES_DB || process.env.PGDATABASE;
  const user = process.env.POSTGRES_USER || process.env.PGUSER;
  const password = process.env.POSTGRES_PASSWORD || process.env.PGPASSWORD;
  const host = process.env.POSTGRES_HOST || process.env.PGHOST;
  const port = process.env.POSTGRES_PORT || process.env.PGPORT || '5432';
  let connectionString = process.env.DATABASE_URL;

  // Accept the individual POSTGRES_* settings used by the deployment example,
  // and Railway's native PG* variables, as well as a single DATABASE_URL.
  if (db && user && password && host) {
    connectionString = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(db)}`;
  }
  if (!connectionString) {
    throw new Error('PostgreSQL settings are missing. Set DATABASE_URL or POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_HOST.');
  }

  // Railway private networking does not require TLS. Set PGSSLMODE=require
  // when connecting through a public PostgreSQL endpoint that requires TLS.
  const ssl = process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined;
  return new Pool({ connectionString, ssl });
}

module.exports = { createPool };
