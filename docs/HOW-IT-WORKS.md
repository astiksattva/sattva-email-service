# How it works (beginner guide)

## The problem
You build static websites (HTML only, no server). A contact form needs *a server* to send email.
Putting email passwords inside a static site would leak them to everyone. So:
**one shared backend** holds all secrets and sends the emails. Websites only *ask* it to send.

```
Visitor fills form on client-site.com
        │  (1) CAPTCHA widget proves "I'm human"
        ▼
 POST /forms/token   ── backend checks project, origin, CAPTCHA ──► gives one-time token
        │  (2)
        ▼
 POST /forms/submit  ── backend checks token, cleans data ──► builds email ──► Gmail/MSG91
        │
        ▼
   Client's inbox
```

## Words you will see

| Word | Meaning |
|---|---|
| **Project** | One client website. Has a name, recipient email, logo, colour, allowed websites. Stored in MySQL. |
| **projectId** | A random ID (UUID) for a project. Put in the website code. **Public, not a secret** — it only says *which* client. |
| **Origin** | The website address the browser reports, e.g. `https://www.client.com`. We compare it *exactly* with the allowed list. |
| **CORS** | Browser rule: a site may only read answers from servers that allow it. We allow only registered origins. |
| **Turnstile (CAPTCHA)** | Cloudflare widget that blocks bots. Backend double-checks the result with Cloudflare. |
| **Submission token** | One-time permission slip made by *our* backend. Valid ~3 minutes, works once, tied to one project + origin. |
| **Rate limit** | Max requests per minute (per visitor, per project, whole service). Stops floods. |
| **Provider** | Thing that really delivers email: Gmail SMTP, MSG91. (`console` just prints, for testing.) |
| **Escaping** | Turning `<script>` into harmless text so visitors can't inject HTML into the email. |

## Why two steps (token, then submit)?
- Step 1 is the *expensive, bot-checked* step (CAPTCHA + Cloudflare call).
- Step 2 only works with the slip from step 1, once. Replaying a captured request fails.
- The slip is stored as a **hash**, so a database leak gives attackers nothing usable.

## What the browser can NEVER decide
Recipient email, sender, email HTML, provider, passwords. All come from the database / `.env`.
A visitor can only send *field values*, and those are validated and escaped.

## Important honesty about static sites
A static site's code is public. Anyone can copy the projectId and fake the `Origin` header
from a script. So no single check is "proof". The *combination* (CAPTCHA + one-time token + rate
limits + quotas + instant disable) makes abuse hard and cheap to stop — not impossible.

## A request, step by step (code tour)

**`POST /api/v1/forms/token`** → `src/routes/forms.js`
1. Rate limits (`middleware/rateLimits.js`).
2. Body checked: `projectId` is a UUID, `captchaToken` present.
3. `projectService.findActive` — project exists and `is_active = 1`?
4. `originService.isOriginAllowed` — exact match?
5. `turnstileService.verify` — ask Cloudflare. If unreachable → refuse (**fail closed**).
6. Cloudflare's reported hostname must belong to the project.
7. `tokenService.issue` — random 32 bytes; save only its SHA-256 hash; return raw token.

**`POST /api/v1/forms/submit`** → same file
1. Rate limits, project + origin checked again.
2. `tokenService.consume` — **one SQL UPDATE** checks hash, project, origin, unused, not expired *and* marks it used. Two simultaneous requests: only one wins.
3. `emailService.sendFormEmail`:
   - `formValidator` — ≤30 fields, text/number/yes-no only, forbidden names (`to`, `html`...) rejected.
   - `templateRenderer` — fills `templates/email.html.hbs` (auto-escaped) + plain-text twin.
   - `providers` picks the project's provider (or the default).
   - Gmail daily cap check, then send **once**.
   - `logService` writes one row (no message text!).
4. Visitor gets `{"ok":true}` only if the provider accepted the email.

## Failure rules (deliberate)
- Provider fails → visitor sees a generic error, log says `failed` + category. **No automatic retry and no switching to another provider**: the first one might have delivered, and you'd send duplicates.
- Gmail cap reached (`GMAIL_DAILY_CAP`, default 400 of Google's 500) → refuse with 503, logged `quota_cap`.
- Cloudflare down → no token, no email.

## Switching Gmail → MSG91 later
1. Fill `send()` in `src/providers/msg91Provider.js`.
2. Set `DEFAULT_EMAIL_PROVIDER=msg91` (all projects) or `PATCH` a project with `{"emailProvider":"msg91"}`.
3. Websites change **nothing**.

## Going live checklist (later)
- Create real Turnstile widgets; put each **secret** in `.env` as `TURNSTILE_SECRET_<NAME>`, set the project's `captchaConfigRef` to that name, use the **sitekey** in the website.
- `NODE_ENV=production` (turns off demo page, `console` provider, hostname-check skip).
- HTTPS in front (nginx/Caddy/host); set `TRUST_PROXY=1`.
- Strong `ADMIN_API_KEY`; MySQL user with only needed rights; DB backups.
