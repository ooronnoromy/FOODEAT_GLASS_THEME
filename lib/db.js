const { Pool } = require('pg');

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required. Set it to the connection URL from your PostgreSQL service.');
  }

  // Railway private networking does not require TLS. Set PGSSLMODE=require
  // when connecting through a public PostgreSQL endpoint that requires TLS.
  const ssl = process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined;
  return new Pool({ connectionString, ssl });
}

module.exports = { createPool };
