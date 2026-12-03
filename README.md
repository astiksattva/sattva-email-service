# Centralized Email Service

One private backend that receives **contact-form submissions from many static websites**
and sends each one as a nicely formatted email to the right client.

Stack: **Node.js + Express + MySQL**. Email via **Gmail SMTP** (now) or **MSG91** (later).
CAPTCHA: **Cloudflare Turnstile**. Full design: `centralized-email-service-plan (1).md`.

> New to this? Read **[docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md)** first. It explains every idea in plain words.

---

## Quick start (local)

Requirements: Node 20+, MySQL running locally.

```bash
npm install
cp .env.example .env        # then edit .env (see below)
npm run db:migrate          # creates database + 3 tables
npm run project:create -- --demo     # creates a test client, prints its projectId
npm run dev                 # starts http://localhost:3000
```

Open the demo form (replace the ID with the one printed above):

`http://localhost:3000/demo/contact-form.html?projectId=YOUR_PROJECT_ID`

Fill it and press **Send**. With the default `DEFAULT_EMAIL_PROVIDER=console` the email is
**printed in the terminal** (not really sent). That proves the whole flow works.

### Turn on real Gmail sending
1. Google Account → turn on **2-Step Verification**.
2. Create an **App Password**: https://myaccount.google.com/apppasswords
3. In `.env` set:
   ```
   DEFAULT_EMAIL_PROVIDER=gmail_smtp
   GMAIL_USER=yourname@gmail.com
   GMAIL_APP_PASSWORD=the-16-letter-app-password
   ```
4. Restart. Create the test project with `--email` set to an inbox you can read.

### Run tests
```bash
npm test      # 16 end-to-end tests. Uses a separate DB "email_service_test". No real emails.
```

## Everyday commands

| What | Command |
|---|---|
| Add a client website | `npm run project:create -- --name "Client" --email info@client.com --origin https://www.client.com --origin https://client.com` |
| Switch a project off instantly | `curl -X PATCH localhost:3000/api/v1/admin/projects/ID -H "X-Admin-Key: KEY" -H "Content-Type: application/json" -d '{"isActive":false}'` |
| See usage / Gmail quota | `curl localhost:3000/api/v1/admin/usage -H "X-Admin-Key: KEY"` |
| See send history | `curl localhost:3000/api/v1/admin/logs -H "X-Admin-Key: KEY"` |

`KEY` = `ADMIN_API_KEY` from your `.env`. More in **[docs/API.md](docs/API.md)**.

## Folder map

```
src/
  server.js            starts the server
  app.js               builds the Express app (security, CORS, routes)
  config/env.js        reads + validates .env
  routes/forms.js      PUBLIC: /forms/token and /forms/submit
  routes/admin.js      OWNER ONLY: manage projects, logs, usage
  services/            the real logic (one file = one job)
  providers/           email senders: console (dev), gmail_smtp, msg91 (placeholder)
  middleware/          rate limits, admin auth, error handling
  templates/           the shared email design (HTML + text)
  db/pool.js           MySQL connection
sql/schema.sql         database tables
scripts/               migrate + create-project helpers
examples/              demo contact form (what a client website does)
tests/                 automated tests
docs/                  explanations
```

## Not done yet (on purpose, "future work")
- **MSG91 adapter** is a placeholder (`src/providers/msg91Provider.js`). Fill `send()` when you have an account.
- No admin dashboard (use the API/scripts), no job queue/auto-retry, no Redis. Rate-limit counters are in memory (fine for one server).
- Not deployed. Before production: real Turnstile widget + secret per site, HTTPS, `NODE_ENV=production`, `TRUST_PROXY` set correctly, DB backups.
