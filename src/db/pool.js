/**
 * pool.js — one shared MySQL connection pool.
 *
 * A "pool" keeps a few connections open and reuses them, which is much faster
 * than opening a new connection for every request.
 *
 * IMPORTANT: always use `?` placeholders: pool.query('... WHERE id = ?', [id]).
 * Never glue user text into SQL strings — that is how "SQL injection" happens.
 */
const mysql = require('mysql2/promise');
const { config } = require('../config/env');

const pool = mysql.createPool({
  host: config.DB_HOST,
  port: config.DB_PORT,
  user: config.DB_USER,
  password: config.DB_PASSWORD,
  database: config.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  timezone: 'Z', // treat all dates as UTC
  dateStrings: false,
});

module.exports = { pool };
