/**
 * migrate.js — creates the database (if missing) and the tables.
 * Run:  npm run db:migrate
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { config } = require('../src/config/env');

(async () => {
  // Connect WITHOUT a database first, so we can create it.
  const conn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    multipleStatements: true,
  });
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${config.DB_NAME}\` CHARACTER SET utf8mb4`
  );
  await conn.query(`USE \`${config.DB_NAME}\``);
  const sql = fs.readFileSync(path.join(__dirname, '../sql/schema.sql'), 'utf8');
  await conn.query(sql);
  await conn.end();
  console.log(`✅ Database "${config.DB_NAME}" is ready.`);
})().catch((err) => {
  console.error('❌ Migration failed:', err.message);
  process.exit(1);
});
