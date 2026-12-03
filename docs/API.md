# API reference

Base: `http://localhost:3000/api/v1`. All bodies are JSON. Errors look like:
`{"error":{"code":"SOME_CODE","message":"Human text"}}`.

## Public (called by client websites)

Both calls must come from an allowed website, i.e. carry its `Origin` header
(browsers add it automatically; with `curl` add `-H "Origin: https://..."`).

### `POST /forms/token`
```json
{ "projectId": "uuid", "captchaToken": "from the Turnstile widget" }
```
→ `200 {"submissionToken":"...","expiresInSeconds":180}`

| Status | code | Meaning |
|---|---|---|
| 400 | `INVALID_INPUT` / `CAPTCHA_FAILED` | bad body / CAPTCHA rejected |
| 403 | `FORBIDDEN` | unknown or disabled project, or origin not allowed (deliberately vague) |
| 429 | `RATE_LIMITED` | slow down |
| 503 | `CAPTCHA_UNAVAILABLE` | Cloudflare unreachable; try again |

### `POST /forms/submit`
Header: `X-Submission-Token: <token>`
```json
{ "projectId": "uuid", "formData": { "name": "Rahul", "email": "r@x.com", "message": "Hi" } }
```
→ `200 {"ok":true,"message":"Message sent"}`

`formData` rules: 1–30 fields; key ≤60 chars (letters, digits, space `_ . -`); value = string ≤2000 / number / boolean.
Forbidden keys: `to from cc bcc replyTo recipient sender html template subject projectId provider token ...`.
If a field named `email` holds one valid address it becomes `Reply-To`.

| Status | code | Meaning |
|---|---|---|
| 400 | `INVALID_INPUT` | bad `formData` (token is already spent: get a new one) |
| 401 | `INVALID_TOKEN` | expired / reused / wrong project or origin |
| 403 | `FORBIDDEN` | project/origin not allowed |
| 413 | `PAYLOAD_TOO_LARGE` | body over 32 KB |
| 502 | `SEND_FAILED` | provider did not accept the email |
| 503 | `TEMPORARILY_UNAVAILABLE` | daily Gmail cap reached |

## Admin (header `X-Admin-Key: <ADMIN_API_KEY>`)

| Method | Path | Purpose |
|---|---|---|
| POST | `/admin/projects` | create project |
| GET | `/admin/projects` | list |
| GET | `/admin/projects/:id` | one project (`:id` = projectId) |
| PATCH | `/admin/projects/:id` | update any field; `{"isActive":false}` disables instantly |
| POST | `/admin/projects/:id/rotate-id` | new projectId; old one stops working |
| GET | `/admin/logs?limit=100&projectId=` | send history |
| GET | `/admin/usage` | last-24h counts + Gmail cap usage |

Create body:
```json
{
  "clientName": "Yana Ophthalmics",
  "recipientEmail": "info@yana.com",
  "allowedOrigins": ["https://www.yana.com", "https://yana.com"],
  "logoUrl": "https://www.yana.com/logo.png",
  "themeColor": "#2563EB",
  "emailSubject": "New website enquiry",
  "emailProvider": null,
  "captchaConfigRef": "TURNSTILE_SECRET_DEFAULT"
}
```
`allowedOrigins`: exact origins, https (http only for `localhost` in dev), no path, no trailing `/`.
`emailProvider`: `null` = global default; or `gmail_smtp` / `msg91` / `console` (dev only).
`captchaConfigRef`: **name** of an env var that holds the Turnstile secret (must start `TURNSTILE_SECRET_`).
