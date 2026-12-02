# Centralized Email Service --- Implementation Plan

**Version:** 1.0\
**Date:** 17 November 2026\
**Purpose:** A private email-sending service for 10--20 static client
websites. This is an internal tool for the owner only, not a public SaaS
platform.

------------------------------------------------------------------------

## 1. Goal

Build one Node.js backend that receives contact-form submissions from
multiple static websites and sends a consistently formatted email
through MSG91.

Each website (project) has: - A stable `projectId` (UUID) identifying
the website. - Server-side client configuration: client name, recipient
email, logo URL, theme colour, allowed website origins, and optional
subject/branding settings. - Flexible form fields: each website can
submit a different set of key-value pairs. - A common responsive HTML
email template that renders the submitted fields safely.

The browser must **never** choose the recipient email, MSG91
credentials, sender address, or arbitrary HTML template.

## 2. Recommended architecture

``` text
Static Website A ─┐
Static Website B ─┼─> Public Form API ─> Validate project + origin
Static Website C ─┤                      + CAPTCHA + rate limits
...               ┘                              |
                                                  v
                                    Verify short-lived submission token
                                                  |
                                                  v
                                    Load project config from database
                                                  |
                                                  v
                                    Sanitize/escape form values
                                                  |
                                                  v
                                    Render common Handlebars template
                                                  |
                                                  v
                                         MSG91 Email API
                                                  |
                                                  v
                                    Configured client inbox
```

**Recommended stack** - Runtime/API: Node.js + NestJS (Express is also
acceptable for a very small first version). - Database: MongoDB. - Email
provider: MSG91 Email API. - Template: Handlebars. - Validation:
`class-validator`/DTOs in NestJS or Zod. - Abuse protection: rate
limiting; Redis is useful for distributed limits and one-time token
storage. MongoDB TTL indexes can be used initially for short-lived
records. - Hosting: HTTPS-enabled VPS or managed Node.js hosting.

## 3. Important identity and security concepts

Do not treat every identifier as a secret. Use separate values for
separate jobs.

  -------------------------------------------------------------------------------
  Value               Purpose               Browser-visible?              Secret?
  ------------------- ----------------- -------------------- --------------------
  `projectId` (UUID)  Identifies a                       Yes                   No
                      website/project                        

  `submissionToken`   Short-lived               Yes, briefly   Bearer credential;
                      permission to                               treat as secret
                      submit one form                        

  `adminApiKey` /     Manage project                      No                  Yes
  admin login         configurations                         

  MSG91 API key       Send email                       Never                  Yes
                      through MSG91                          
  -------------------------------------------------------------------------------

A UUID is an identifier, not authentication. Anyone who discovers a
public `projectId` may be able to try using it. A temporary token helps
only when issuance and redemption are protected by additional controls.

## 4. Secure public form flow

Use a two-step flow:

### Step A --- Request a short-lived submission token

The website requests a token for its configured project:

``` http
POST /api/v1/forms/token
Content-Type: application/json

{
  "projectId": "PROJECT_UUID",
  "captchaToken": "CAPTCHA_PROVIDER_TOKEN"
}
```

Backend actions: 1. Validate the UUID and ensure the project is active.
2. Check the request `Origin` against that project's exact allowlist
(for example, `https://www.client-site.com`). Do not use substring
matching. 3. Verify CAPTCHA with the CAPTCHA provider on the server. Do
not trust a CAPTCHA result supplied as a boolean by the browser. 4.
Apply IP, project, and global rate limits. 5. Generate a
cryptographically random token (at least 32 random bytes). 6. Store only
a hash of the token, with project ID, allowed origin, expiry, and unused
status. 7. Return the raw token and a short expiry (for example, 2--5
minutes).

Example response:

``` json
{
  "submissionToken": "random-one-time-value",
  "expiresInSeconds": 180
}
```

### Step B --- Submit the form once

``` http
POST /api/v1/forms/submit
Content-Type: application/json
X-Submission-Token: RANDOM_ONE_TIME_VALUE

{
  "projectId": "PROJECT_UUID",
  "formData": {
    "name": "Rahul",
    "email": "rahul@example.com",
    "phone": "9876543210",
    "message": "Please contact me"
  }
}
```

Backend actions: 1. Validate request size, content type, project UUID,
and form-data structure. 2. Hash the supplied token and atomically
find-and-consume the matching unused token. 3. Confirm it has not
expired and is bound to the same project and origin. 4. Re-check project
active status and origin allowlist. 5. Enforce per-project and per-IP
submission limits. 6. Load the recipient and branding configuration from
MongoDB. Never accept recipient email or sender address from `formData`.
7. Escape all user-supplied text before inserting it into HTML. Render
only the server-owned Handlebars template. 8. Send through MSG91 using
credentials stored in environment secrets. 9. Record the provider result
and a minimal audit log; do not log CAPTCHA tokens, submission tokens,
API keys, or full message contents unnecessarily.

**Token storage:** Use Redis with an atomic consume operation where
available. For a MongoDB-first implementation, use a unique token-hash
record and an atomic `findOneAndUpdate` that changes `used: false` to
`used: true`; add a TTL index on `expiresAt` for cleanup. A token must
not be accepted twice, including during concurrent requests.

### Critical limitation

A static website cannot keep a permanent secret. Its project UUID,
CAPTCHA site key, and browser code can be inspected. `Origin` and CORS
checks are useful browser controls, but they are not proof of identity:
non-browser clients can forge headers. CAPTCHA, short-lived one-time
tokens, rate limits, monitoring, and provider-side limits work together
to reduce abuse. They do not make a public contact form impossible to
abuse.

## 5. Project configuration model

Example MongoDB document:

``` json
{
  "_id": "MongoDB document id",
  "projectId": "stable-project-uuid",
  "clientName": "Yana Ophthalmics",
  "recipientEmail": "info@example.com",
  "allowedOrigins": [
    "https://example.com",
    "https://www.example.com"
  ],
  "logoUrl": "https://example.com/logo.png",
  "themeColor": "#2563EB",
  "emailSubject": "New website enquiry",
  "isActive": true,
  "createdAt": "date",
  "updatedAt": "date"
}
```

Recommendations: - Create `projectId` on the backend; never let the
browser create or modify project configuration. - Add a unique database
index on `projectId`. - Store exact HTTPS origins, not arbitrary
wildcard domains. - Validate logo URLs when saving configuration; allow
HTTPS only and consider restricting to approved domains to reduce
tracking or unsafe remote content. - Keep recipient addresses and MSG91
settings server-side. - Admin create/update/deactivate operations must
require authentication and authorization.

## 6. Flexible form data and email rendering

Accept a JSON object of key-value pairs, but do not accept unlimited or
arbitrary data.

Suggested initial limits: - Maximum request body: 16--32 KB. - Maximum
30 fields. - Key length: up to 60 characters. - Text value length: up to
2,000 characters per field. - Accept only strings, numbers, booleans,
and simple date values; reject nested objects, arrays, files, and HTML
unless a later requirement explicitly needs them. - Reject
reserved/internal keys such as `to`, `from`, `recipientEmail`, `html`,
`template`, and `projectId` inside `formData`.

Render field labels and values as escaped text. Never use raw
triple-brace Handlebars output for user input. Do not let the browser
submit a ready-made HTML email.

For email delivery: - Use a verified sender/domain configured in
MSG91. - Set `Reply-To` to the submitted customer email only after
validating it as a single email address; do not use it as the sender. -
Keep the recipient fixed in the project configuration. - Consider a
maximum message length and a plain-text alternative.

## 7. API endpoints

  ----------------------------------------------------------------------------------------------
  Method            Endpoint                                 Purpose           Access
  ----------------- ---------------------------------------- ----------------- -----------------
  `POST`            `/api/v1/forms/token`                    Issue short-lived Public, protected
                                                             token             by CAPTCHA and
                                                                               limits

  `POST`            `/api/v1/forms/submit`                   Submit form and   Public, one-time
                                                             send email        token required

  `POST`            `/api/v1/admin/projects`                 Create project    Admin only

  `GET`             `/api/v1/admin/projects`                 List projects     Admin only

  `GET`             `/api/v1/admin/projects/:id`             View project      Admin only
                                                             config            

  `PATCH`           `/api/v1/admin/projects/:id`             Update project    Admin only
                                                             config            

  `POST`            `/api/v1/admin/projects/:id/rotate-id`   Rotate project    Admin only
                                                             UUID if           
                                                             exposed/abused    

  `GET`             `/api/v1/admin/logs`                     View delivery     Admin only
                                                             logs              
  ----------------------------------------------------------------------------------------------

Do not expose a public endpoint that returns recipient addresses or
private project configuration.

## 8. Suggested database collections

### `projects`

Stores project UUID, client branding, recipient email, allowed origins,
active state, and configuration.

### `submission_tokens`

Stores token hash, project ID, origin, expiry, and used state. Apply
automatic expiry cleanup.

### `email_logs`

Stores project ID, timestamp, provider message/reference ID, status,
error category, and request correlation ID. Avoid storing full personal
form contents unless there is a clear business need and retention
policy.

### `admin_users`

Only needed if an admin dashboard/login is built. Store password hashes
using a modern password-hashing algorithm; never store plaintext
passwords.

## 9. Security checklist

-   [ ] HTTPS everywhere; redirect HTTP to HTTPS.
-   [ ] MSG91 API key only in server environment variables/secret
    manager.
-   [ ] Admin routes protected with authentication and authorization.
-   [ ] Exact per-project origin allowlist and restrictive CORS.
-   [ ] Server-verified CAPTCHA on token issuance.
-   [ ] Short-lived, random, single-use submission tokens.
-   [ ] Atomic token consumption to prevent replay and race conditions.
-   [ ] Per-IP, per-project, and global rate limits.
-   [ ] Request body and field-count limits.
-   [ ] Strict schema validation and safe HTML escaping.
-   [ ] Recipient and sender selected only from server configuration.
-   [ ] Generic public error messages; detailed errors only in protected
    logs.
-   [ ] No secrets or full form payloads in application logs.
-   [ ] Alerts for unusual volume, repeated failures, and quota
    consumption.
-   [ ] Ability to disable a project immediately.
-   [ ] Backups, dependency updates, and security patches.
-   [ ] Review MSG91 terms and plan rules before routing multiple client
    websites through one account.

## 10. Delivery reliability and quota management

-   Track monthly usage globally and per project.
-   Set an internal warning threshold (for example, 70% and 90% of the
    provider quota).
-   Stop or queue sending safely if the provider rejects requests or
    quota is exhausted; do not report success when delivery has not been
    accepted.
-   Use provider message IDs and webhook/status callbacks if available
    in the chosen MSG91 product.
-   Do not blindly retry a send after an ambiguous timeout; it may
    create duplicate emails. Use a delivery job with an idempotency key
    and reconcile provider status where possible.
-   Keep a provider abstraction (`EmailProvider`) so another
    transactional provider can be added later without changing the
    public form API.

## 11. Implementation phases

### Phase 1 --- Secure core

1.  Create NestJS project and environment configuration.
2.  Connect MongoDB and create project model/index.
3.  Build admin-only project creation/configuration (initially can be a
    protected seed script).
4.  Build token issuance with CAPTCHA verification, origin checks, and
    rate limits.
5.  Build one-time token consumption and form validation.
6.  Integrate MSG91 and the common Handlebars email template.
7.  Add minimal email logs and quota counters.

### Phase 2 --- Website integration

1.  Register one test website.
2.  Add project UUID to its frontend configuration.
3.  Implement token request and form submission.
4.  Test success, invalid fields, expired token, reused token, wrong
    origin, CAPTCHA failure, and rate limiting.
5.  Integrate a second website with a different field set.

### Phase 3 --- Operational hardening

1.  Add admin dashboard if needed.
2.  Add alerts and quota reporting.
3.  Add provider status webhooks if supported.
4.  Add backups, monitoring, and documented recovery.
5.  Add another provider only if the MSG91 quota or reliability requires
    it.

## 12. Acceptance criteria

The first version is complete when: - 10--20 projects can be configured
independently. - Each project has its own stable UUID, recipient, logo,
theme, and allowed origins. - Different websites can submit different
key-value form fields. - All emails use the same responsive template
with the correct client branding. - A project cannot select another
project's recipient by changing frontend data. - Expired, reused,
invalid, or wrong-project tokens are rejected. - CAPTCHA and rate limits
prevent trivial automated abuse. - MSG91 credentials never appear in
frontend bundles or browser requests. - Logs show delivery status
without exposing secrets or unnecessary personal data. - A project can
be disabled quickly if it is abused.

## 13. Final recommendation

Build this as a **private, single-owner centralized email service**, not
a SaaS product. Use a stable project UUID for routing, plus a separate
short-lived one-time submission token for each form attempt. Protect
token issuance with server-verified CAPTCHA, exact origin allowlisting,
and rate limits. Keep all recipient details and provider credentials in
the backend.

Start with one website, prove the complete flow, then onboard the
remaining websites. This is safer and easier to debug than integrating
all 10--20 websites at once.


---

## 14. Personal Gmail account as an SMTP provider (verified 17 November 2026)

The owner may optionally connect a **personal `@gmail.com` account** to the backend using Gmail SMTP. This is technically possible, but it is not the recommended long-term production provider for a service serving up to 100 websites.

### Official sending limit

Google's current published limit for a personal Gmail account is **up to 500 outgoing messages per day**. Google describes the limit as a daily limit and may temporarily stop sending when it is exceeded; sending usually becomes available again within 1–24 hours.

Important clarifications:
- Google does **not** publish a guaranteed monthly quota for personal Gmail SMTP.
- Do not describe this as a guaranteed 15,000 emails/month. `500 × 30 = 15,000` is only theoretical arithmetic, not a monthly allowance or delivery guarantee.
- The limit is shared by the account across Gmail and connected clients/apps; it is not 500 messages per website.
- The limit can be affected by recipient counts, bounce rates, suspicious activity, and anti-abuse enforcement. Google may restrict sending before or after unusual activity.
- For this project, one contact-form submission should normally create one email to the configured client inbox. Do not put many recipients in one message to work around limits.

Official references:
- Personal Gmail sending limits: https://support.google.com/mail/answer/22839
- Gmail SMTP server and ports: https://developers.google.com/workspace/gmail/imap/imap-smtp
- Google App Passwords: https://support.google.com/mail/answer/185833

### Gmail SMTP connection details

| Setting | Value |
|---|---|
| SMTP host | `smtp.gmail.com` |
| Port | `465` with implicit SSL/TLS, or `587` with STARTTLS |
| Username | Full personal Gmail address |
| Authentication | Google-supported authentication; if using an App Password, 2-Step Verification must be enabled |
| Password | App Password, never the normal Gmail password |
| Sender | The authenticated Gmail account / permitted alias |

Google recommends "Sign in with Google" where supported. App Passwords are a fallback and are available only for eligible accounts with 2-Step Verification enabled. Google may not show the App Password option for some account configurations, including certain Advanced Protection or organization-managed accounts. App Passwords are revoked when the Google Account password is changed.

### Important production cautions

- Keep Gmail credentials/App Password only in backend secrets or a secret manager. Never send them to the browser or commit them to Git.
- Use Gmail only as an optional provider adapter, not as the guaranteed delivery foundation for 100 websites.
- All websites share the same account quota if they use the same Gmail account.
- A quota error must be recorded as a failed/deferred send; do not tell the visitor that an email was sent when Gmail rejected it.
- Add a queue, retry policy with backoff, per-project limits, global quota monitoring, and an alert before the daily cap is approached. Do not retry repeatedly after a quota rejection.
- A Gmail SMTP connection being accepted does not guarantee inbox placement. Messages can still be delayed, rejected, or classified as spam.
- Do not use a personal Gmail account for bulk marketing or unsolicited email. This service is intended for low-volume, user-initiated transactional contact-form notifications.
- For a reliable 100-website production setup, prefer a transactional email provider or a verified business-domain email service designed for application sending. Keep MSG91 and SMTP behind the same provider interface so the provider can be changed without modifying frontend integrations.

### Recommended provider strategy

1. **Development/testing:** personal Gmail SMTP may be used for a small number of test submissions, if the account supports the required authentication.
2. **Low-volume private use:** Gmail SMTP can be an optional fallback, with strict monitoring and no promise of a monthly quota.
3. **Production across up to 100 websites:** use a transactional email provider with documented application-sending limits, domain authentication (SPF, DKIM, DMARC), delivery events, and a plan suitable for the expected volume. MSG91 is one possible adapter, not a mandatory dependency.
4. **Architecture rule:** frontend endpoints and project UUID/token flow remain identical regardless of provider. Only the backend provider configuration changes.

### Acceptance tests for Gmail SMTP adapter

- [ ] Credentials are loaded only from backend secrets.
- [ ] SMTP connection uses TLS on port 465 or STARTTLS on port 587.
- [ ] The system handles authentication failure without exposing credentials.
- [ ] The system records provider rejection/quota errors.
- [ ] The queue does not create an infinite retry loop after a daily quota error.
- [ ] The dashboard shows daily estimated usage and warns before the configured safety threshold.
- [ ] Switching a project from Gmail SMTP to another provider requires no frontend changes.

**Decision:** Personal Gmail SMTP is technically possible and may be free to use within Google's limits, but it is not a guaranteed free email-sending plan and has no guaranteed monthly quota. Do not design the 100-website production service around a promise of 500 emails every day.


---

## 15. Required dual-provider architecture: MSG91 + Personal Gmail SMTP

**Mandatory project decision:** Version 1 must support BOTH providers:
1. **MSG91 Email API**
2. **Personal Gmail account through Gmail SMTP**

Neither provider is to be removed or hard-coded as the only option. The owner chooses the provider in the protected backend project configuration. The frontend form integration remains identical whichever provider is selected.

### Provider selection model

Each project configuration must include:

```json
{
  "projectId": "stable-project-uuid",
  "emailProvider": "msg91",
  "providerConfigRef": "server-side-secret-reference",
  "recipientEmail": "client@example.com",
  "allowedOrigins": ["https://client.example.com"],
  "isActive": true
}
```

`emailProvider` is an enum with the supported values `msg91` and `gmail_smtp`. `providerConfigRef` points to a secret stored only on the server; it must never contain a password or API key in a public response.

The owner can change a project's provider in the protected admin configuration:
- `msg91`: send using the MSG91 Email API and the server-side MSG91 credential.
- `gmail_smtp`: send using the configured personal Gmail account's SMTP connection and its server-side App Password (or another supported Google authentication method).

The admin configuration may also support a **global default provider**, while allowing an explicit per-project override. The resolved provider must be recorded in the delivery log.

### Provider adapter contract

Create one internal interface, for example `EmailProvider.send(message)`, with two implementations:
- `Msg91EmailProvider`
- `GmailSmtpEmailProvider`

The common email service is responsible for validating the project, consuming the one-time token, loading the recipient, rendering the shared template, and creating the normalized message. It then calls the selected adapter. Provider-specific credentials and API details remain inside the adapter.

The frontend always uses the same two public endpoints:
- `POST /api/v1/forms/token`
- `POST /api/v1/forms/submit`

No frontend code, UUID, token format, form payload, or email template needs to change when the owner switches a project from MSG91 to Gmail SMTP.

### Provider configuration and secret handling

- MSG91 API credentials are stored in backend environment secrets or a secret manager.
- Gmail SMTP credentials are stored separately in backend environment secrets or a secret manager.
- For Gmail SMTP use `smtp.gmail.com`, port `465` with implicit TLS or `587` with STARTTLS. Use a Google App Password only where the account supports it and 2-Step Verification is enabled; never use the normal Gmail password.
- Do not store SMTP passwords or MSG91 API keys in MongoDB project documents. Store only a secret reference/name there.
- Do not expose provider selection, secret references, SMTP credentials, or MSG91 credentials in public project lookup responses.
- Admin-only configuration endpoints must authenticate and authorize the owner before changing a project's provider.

### Sending, fallback, and failure behavior

Provider selection is explicit. **Do not silently switch providers on a send failure.** Silent fallback can send duplicate messages if the first provider accepted the message but its response timed out.

If a provider fails:
1. Record the selected provider, timestamp, normalized error category, and request correlation ID.
2. Mark the attempt as failed or uncertain; do not tell the visitor that the email was sent unless the provider accepted it.
3. Retry only with a bounded policy and an idempotency/reconciliation strategy where supported.
4. If the owner wants to use the other provider, change the project setting in the protected admin configuration or initiate a controlled retry after checking the first attempt's status.

A future explicit fallback policy may be added, but it must be opt-in, documented, and designed to avoid duplicate sends.

### Owner controls

The private admin configuration should allow the owner to:
- Select MSG91 or Gmail SMTP for each project.
- Set a global default provider.
- Override the provider for an individual project.
- Enable/disable a provider without deleting its configuration.
- Test provider connectivity with a controlled test email.
- View per-provider and per-project delivery logs and usage.
- See Gmail daily-limit warnings and MSG91 monthly-plan quota warnings.
- Disable a project immediately if suspicious submissions are detected.

### Current rollout scope and growth target

- **Initial rollout:** 10 client websites.
- **Architecture target:** support onboarding up to 100 websites without changing the public API contract or frontend integration.
- Capacity for 100 websites is not a promise that either email account/provider can send unlimited messages. Actual sending capacity depends on each provider's documented limits, account status, plan, domain reputation, and traffic.
- Track usage globally and per project. Configure conservative daily/monthly internal caps for Gmail and MSG91, plus alerts before the provider's published limits are reached.
- Do not pool or multiply Gmail daily limits by the number of websites. If all projects use one Gmail account, they share that account's sending limits.

### Dual-provider acceptance criteria

- [ ] Both `msg91` and `gmail_smtp` adapters are implemented and selectable by the owner.
- [ ] A project can use MSG91 while another project uses Gmail SMTP.
- [ ] The owner can change a project's selected provider without frontend changes.
- [ ] Both providers use the same validated message model and common HTML template.
- [ ] Provider credentials are never stored in frontend code, public API responses, or ordinary project documents.
- [ ] Provider selection and delivery outcome are visible in protected logs.
- [ ] A provider failure does not silently trigger a second send through the other provider.
- [ ] Gmail and MSG91 usage are monitored independently.
- [ ] The system starts with 10 projects and is load-tested/operationally tested toward the 100-project target.

**Final architecture decision:** Build one private centralized email service with a provider-independent sending engine and two first-class delivery adapters: MSG91 Email API and Personal Gmail SMTP. The owner chooses the provider per project (with an optional global default). All 10 initial websites—and up to 100 as the system grows—use the same secure token and form-submission API.


---

## 16. CAPTCHA architecture: Cloudflare Turnstile (recommended)

**Selected CAPTCHA provider:** Cloudflare Turnstile, using the **Managed** widget mode.

Why this choice:
- It is designed as a CAPTCHA alternative and usually verifies visitors without asking them to solve image puzzles.
- It works on static websites even when those websites are not hosted or proxied by Cloudflare.
- The Free plan currently lists up to 20 widgets, up to 10 hostnames per widget, and unlimited challenges/verification requests. This is sufficient for the initial 10 websites and can cover up to 100 website hostnames if widgets are grouped appropriately. Recheck plan limits before rollout because vendor plans can change.
- The backend must still verify every token through Cloudflare Siteverify. A frontend widget alone provides no protection.

Official references:
- Get started: https://developers.cloudflare.com/turnstile/get-started/
- Server-side validation: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- Plans and limits: https://developers.cloudflare.com/turnstile/plans/

### Frontend and backend responsibilities

**Frontend (each static website):**
1. Load the Cloudflare Turnstile JavaScript widget on the contact form.
2. Use the widget's public `sitekey` only. The sitekey is not a secret.
3. Prefer `Managed` mode. The widget may complete in the background or request a simple interaction when Cloudflare decides it is needed.
4. When the visitor submits the form, obtain the current Turnstile response token.
5. Call the backend token endpoint with `projectId` and `captchaToken`.
6. If the backend returns the application's short-lived submission token, immediately call the form-submit endpoint with that token and the form key-value data.
7. If Turnstile expires, errors, or the backend rejects verification, reset/re-run the widget and ask the visitor to submit again.

**Backend (Node.js/NestJS):**
1. Load the project by its stable `projectId`; ensure it is active.
2. Resolve the project's CAPTCHA configuration reference to the correct Turnstile secret. Never accept a secret from the browser.
3. Check the request Origin against the project's exact allowlisted origin. Treat Origin as a browser control, not proof of identity.
4. Apply IP, project, and global rate limits before calling third-party verification.
5. Call Cloudflare Siteverify from the backend:
   `POST https://challenges.cloudflare.com/turnstile/v0/siteverify`
   Send the server-side `secret` and browser-provided `response` token. The visitor IP may be sent where appropriate.
6. Require `success: true`. Also verify the returned hostname matches one of the project's configured allowed hostnames. If an action or custom data value is configured, verify it matches the expected value.
7. Only after successful verification, generate the application's own cryptographically random submission token, store only its hash, bind it to the project and origin, set a short expiry (for example 2–3 minutes), and mark it unused.
8. Return the raw application submission token to the frontend.
9. On `/forms/submit`, atomically consume that application token once, validate the form payload, load the server-side recipient configuration, render the safe common template, and send through the selected MSG91 or Gmail SMTP provider.

### Important: two different tokens

Do not confuse these tokens:

| Token | Generated by | Purpose | Lifetime / use |
|---|---|---|---|
| Turnstile CAPTCHA token | Cloudflare widget in browser | Proves the browser completed Turnstile | Expires after 5 minutes; single-use validation |
| Application submission token | Our Node.js backend | Authorizes one submission for one project | Recommended 2–3 minutes; single-use, stored hashed |

The Turnstile token is verified with Cloudflare. The application token is verified and consumed by our own backend. They are separate security layers.

### Complete request sequence

```mermaid
sequenceDiagram
    participant V as Visitor
    participant FE as Static Website
    participant API as Node.js API
    participant DB as MongoDB
    participant CF as Cloudflare Turnstile
    participant MAIL as MSG91 or Gmail SMTP

    V->>FE: Fill contact form and click Submit
    FE->>CF: Complete Managed Turnstile widget
    CF-->>FE: CAPTCHA response token
    FE->>API: POST /api/v1/forms/token (projectId, captchaToken)
    API->>DB: Load active project and CAPTCHA config reference
    DB-->>API: Project settings
    API->>API: Check Origin and rate limits
    API->>CF: Siteverify (secret, response token)
    CF-->>API: success + hostname + validation metadata
    API->>API: Verify success and expected hostname
    API->>DB: Store hash of new app token, expiry, project, unused
    API-->>FE: Return short-lived application submission token
    FE->>API: POST /api/v1/forms/submit (projectId, app token, formData)
    API->>DB: Atomically consume app token once
    API->>DB: Load recipient and email configuration
    API->>API: Validate fields and render common HTML template
    API->>MAIL: Send via configured provider
    MAIL-->>API: Provider acceptance / failure
    API-->>FE: Submission result
```

### Widget and key management for multiple websites

- Create separate Turnstile widgets for production and development/staging environments.
- Register only hostnames controlled by the owner. Do not use an unrestricted widget.
- Keep each widget's public sitekey in the corresponding static website configuration.
- Keep each widget's secret key only in backend environment secrets/secret manager.
- Store only a `captchaConfigRef` in the MongoDB project record; do not store the secret itself in an ordinary project document.
- The Free plan currently allows up to 20 widgets and 10 hostnames per widget. For 10 initial sites, create a manageable widget grouping. For growth toward 100 sites, group only domains that share the same security configuration; a widget can cover up to 10 registered hostnames. Keep the backend mapping from each project to its widget secret explicit.
- If a project has multiple hostnames such as apex and `www`, register both hostnames.
- Use a separate widget/key set for staging so staging tokens and secrets cannot be used as production credentials.

### Security rules

- Never trust a `captchaPassed: true` flag from the browser.
- Never put the Turnstile secret key in frontend code, HTML, a public JSON response, or a Git repository.
- Always call Siteverify from the backend. If Cloudflare verification is unavailable or returns an error, fail closed: do not issue an application token and do not send an email.
- Verify the returned hostname against the project's allowed hostnames.
- Turnstile tokens expire after 300 seconds and are single-use; on expiry or duplicate validation, ask the visitor to complete the widget again.
- Keep the separate application token short-lived and single-use too.
- Use HTTPS, request-size limits, field validation, CAPTCHA, per-IP/project/global rate limits, and monitoring together. CAPTCHA is not a substitute for rate limiting.
- CORS and Origin checks help browsers but do not stop scripts that forge HTTP headers.
- Do not log raw CAPTCHA tokens, application tokens, secret keys, or full form contents unnecessarily.

### CAPTCHA failure behavior

- Missing/invalid/expired/reused CAPTCHA token: reject token issuance; return a safe message asking the visitor to retry.
- Siteverify timeout or Cloudflare outage: do not bypass CAPTCHA; return a temporary service error and do not send email.
- Hostname mismatch: reject and log a security event.
- Rate limit exceeded: reject with HTTP 429 and a retry message.
- Successful CAPTCHA but invalid form: reject the form; the visitor must obtain a fresh application token before retrying.
- Successful CAPTCHA and valid form: issue application token, then accept one form submission.

### CAPTCHA acceptance checklist

- [ ] Turnstile Managed widget appears/executes on each production contact form.
- [ ] Each site uses the correct public sitekey.
- [ ] Backend resolves the matching secret key from a server-side secret store.
- [ ] Backend calls Siteverify for every token issuance request.
- [ ] Invalid, expired, reused, or wrong-hostname CAPTCHA tokens are rejected.
- [ ] No application submission token is issued when Siteverify fails or times out.
- [ ] Application submission token is stored hashed, expires quickly, and is consumed atomically once.
- [ ] CAPTCHA and application-token secrets never appear in frontend bundles or logs.
- [ ] Development and production keys/widgets are separate.
- [ ] CAPTCHA failure, provider outage, and rate-limit cases are covered by tests.

**Final CAPTCHA decision:** Use Cloudflare Turnstile Managed mode on the frontend and mandatory Siteverify validation in the backend. The browser obtains the CAPTCHA token; the backend verifies it with Cloudflare and only then issues its own short-lived one-time application submission token. This flow is independent of the email provider, so the same protection applies whether the project sends through MSG91 or Personal Gmail SMTP.
