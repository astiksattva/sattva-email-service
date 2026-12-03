/** server.js — starts the HTTP server. Run with: npm start  (or npm run dev) */
const { config } = require('./config/env');
const { app } = require('./app');
const { pool } = require('./db/pool');
const tokens = require('./services/tokenService');

(async () => {
  try {
    await pool.query('SELECT 1'); // fail early if MySQL is unreachable
  } catch (err) {
    console.error(`❌ Cannot connect to MySQL (${config.DB_HOST}:${config.DB_PORT}): ${err.message}`);
    console.error('   Is MySQL running? Did you run: npm run db:migrate ?');
    process.exit(1);
  }
  tokens.startCleanupTimer();
  app.listen(config.PORT, () => {
    console.log(`✅ Email service on http://localhost:${config.PORT}  (provider default: ${config.DEFAULT_EMAIL_PROVIDER})`);
    if (!config.isProduction) console.log(`   Demo form: http://localhost:${config.PORT}/demo/contact-form.html?projectId=<ID>`);
  });
})();
