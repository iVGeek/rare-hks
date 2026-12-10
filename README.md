# RAREHOOKS

Hand-crafted crochet caps from Nairobi. Street culture, real stitches, rare since day one — **Nairobi to the world**. RAREHOOKS is a small e-commerce store: a public storefront and cart, Paystack checkout, an admin panel for products/orders/messages, Supabase-backed data and image storage, and Gmail order/password emails.

## Contents

- [Tech stack](#tech-stack)
- [Features](#features)
- [Quick local setup](#quick-local-setup)
- [Environment variables](#environment-variables)
- [Supabase setup](#supabase-setup)
- [Paystack setup](#paystack-setup)
- [Gmail app password](#gmail-app-password)
- [Deployment (Render)](#deployment-render)
- [API endpoints](#api-endpoints)
- [Admin usage](#admin-usage)
- [Security notes](#security-notes)
- [Known limitations](#known-limitations)
- [Project structure](#project-structure)

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Runtime | Node.js 18+ (ES modules), Express 4 |
| Frontend | Plain HTML / CSS / JavaScript — no framework or build step |
| Database | Supabase (Postgres) with an in-memory store + async sync |
| Images | Supabase Storage bucket `store-images` |
| Payments | Paystack (KES; amounts sent in subunits, i.e. KES × 100) |
| Email | Nodemailer over Gmail SMTP with an app password |
| Supporting libs | `cors`, `dotenv`, `axios`, `multer` (memory storage, 8 MB limit) |
| Tests | Node's built-in `node:test` + `node:assert/strict` — no new dependencies |

Key pages: `index.html` (storefront), `admin.html` (admin panel at `/admin`), `payment-success.html` (Paystack callback).

## Features

- **Storefront** — product grid loaded from `/api/products`, slide-out cart persisted in `localStorage` (`rarehooks_cart`), quantity controls, toasts and responsive styling.
- **Checkout & cart** — shipping form (name, email, phone, address, city, country, postal code, notes) with server-side validation (`utils/validate.js`) and server-side price calculation (`utils/pricing.js`).
- **Paystack** — transaction initialization on the server; the browser is redirected to Paystack and then back to `/payment-success.html`, which confirms the payment.
- **Order flow** — pending order created at checkout (stock is reserved immediately); confirmation verifies the reference with Paystack via the browser callback **and** a signed webhook before marking the order paid and emailing the customer. Pending orders can be cancelled from the admin panel to release stock.
- **Health check** — `GET /api/health` for uptime monitors.
- **Reservation expiry** — abandoned pending orders automatically release their stock after 30 minutes (configurable), checked every 5 minutes.
- **Order tracking** — confirmation returns a signed tracking link (`/track-order.html?token=...`) that shows payment/shipping status without exposing PII.
- **CI** — GitHub Actions runs syntax checks and `npm test` on pushes/PRs.
- **Deploy readiness** — `DEPLOY.md` + `npm run check:env` for production config checks.
- **Admin panel** — login/logout, product CRUD, order status & shipping-status updates, contact-message inbox, admin-account management and forgot/reset-password flow.
- **Supabase** — tables for products, orders, admins and messages; public `store-images` bucket for product photos; graceful fallback to seed products when Supabase is not configured.
- **Email** — order confirmations, stateless password-reset codes (valid 15–30 minutes) and password-change notices; falls back to console logging when Gmail is not configured.

## Quick local setup

```bash
git clone <your-repo-url> rarehooks
cd rarehooks
npm install

# Create your local config (Windows: copy .env.example .env)
cp .env.example .env
# Then edit .env with your own values.

npm start          # http://localhost:3000  |  admin at http://localhost:3000/admin
```

Useful commands:

| Command | What it does |
| --- | --- |
| `npm start` | Run the server once (`node server.js`). |
| `npm run dev` | Auto-restart on file changes (`node --watch server.js`). |
| `npm test` | Run the unit tests (`node --test tests`). |

`.env` is git-ignored — never commit secrets. The server waits for the store to initialize before listening, and logs `RAREHOOKS running on http://localhost:<PORT>` when ready.

## Environment variables

Set these in `.env` locally, or in your host's dashboard in production.

| Variable | Required | What it does |
| --- | --- | --- |
| `PORT` | No (default `3000`) | HTTP port the Express server listens on. |
| `ADMIN_PASSWORD` | Recommended | Plain-text master password. The server hashes it with **scrypt** at startup; the plaintext is never stored. |
| `ADMIN_PASSWORD_HASH` | Alternative to `ADMIN_PASSWORD` | Pre-hashed master password in `scrypt:<saltHex>:<hashHex>` format. Legacy 64-hex SHA-256 hashes are still accepted and transparently upgraded on the next successful login. Takes precedence when both are set. |
| `ADMIN_EMAIL` | Recommended for password reset | Email address of the master admin. The forgot-password flow only issues a reset code when the requested address matches an admin account's email. |
| `SESSION_SECRET` | Recommended in production | Secret used to sign admin session tokens. Falls back to `ADMIN_PASSWORD_HASH` / `ADMIN_PASSWORD` when omitted. Changing it invalidates all sessions. |
| `ALLOWED_ORIGINS` | Optional | Comma-separated CORS origins. Same-origin requests only by default. |
| `PUBLIC_BASE_URL` | Recommended | Public site URL used for tracking links in emails (e.g. `https://your-store.com`). |
| `RESERVATION_MINUTES` | Optional (default `30`) | Grace period before an unpaid pending order is expired and its stock released. |
| `SUPABASE_URL` | Recommended | Supabase project URL from **Settings → API**. Without it, the app runs on in-memory fallback data. |
| `SUPABASE_SERVICE_KEY` | Recommended | Supabase `service_role` key for server-side reads/writes and storage uploads. Server-only — never ship it to the browser and do not use it in client code. |
| `PAYSTACK_SECRET_KEY` | Yes, for checkout | Paystack secret key: `sk_test_...` in test mode, `sk_live_...` in production. Used to initialize and verify transactions. |
| `GMAIL_USER` | Optional | Gmail address used as the SMTP login and `From` address for outgoing mail. |
| `GMAIL_APP_PASSWORD` | Optional | 16-character Gmail app password. Both Gmail vars must be set for real email; otherwise emails are logged to the console. Reset codes are **never** returned in API responses. |
| `STORE_IMAGE_BASE_URL` | Optional | Base URL prepended to default product image filenames. Defaults to the legacy project storage path when omitted. |

> Prefer setting `ADMIN_PASSWORD` and letting the app generate the scrypt hash. If you must pre-hash, store the result in `ADMIN_PASSWORD_HASH` using the same `scrypt:<saltHex>:<hashHex>` format the app produces.

## Supabase setup

1. Create a project and open **SQL Editor**. Paste and run [`db/migration.sql`](db/migration.sql). It creates:
   - `products`, `orders`, `admin_accounts`, `contact_messages`
   - six seeded products (`jungle-green`, `blue-dream`, `cream-la`, `pink-haze`, `bronx`, `blood-blue`)
2. Go to **Storage → New bucket**, name it exactly **`store-images`**, and make it **public** so `getPublicUrl()` returns usable image URLs. The upload endpoint writes to `uploads/<random-name>.<ext>` inside this bucket.
3. Go to **Settings → API**, copy the **Project URL** into `SUPABASE_URL` and the **service_role** key into `SUPABASE_SERVICE_KEY`.
4. On first boot, if the tables are empty, the app seeds its in-memory store with fallback products (and the master admin from `ADMIN_PASSWORD` / `ADMIN_PASSWORD_HASH`). Changes are then synced back to Supabase asynchronously.

## Paystack setup

1. In the Paystack dashboard, use **Test** mode while developing (`sk_test_...`). Switch to **Live** keys (`sk_live_...`) only in production, and keep them out of source control.
2. Amounts are passed in KES and converted to subunits by multiplying by 100 (`Math.round(amount * 100)`).
3. The callback URL is derived from the incoming request as `<x-forwarded-proto || protocol>://<host>/payment-success.html`. Behind Render, `x-forwarded-proto` is supplied by the proxy; make sure the public HTTPS origin is used. Register/allow that callback URL in Paystack if your dashboard requires it.
4. `/api/confirm-payment` calls Paystack's `/transaction/verify/:reference` **server-side** before marking an order paid — a client claiming success is never trusted.
5. **Webhook (recommended):** in the Paystack dashboard set the webhook URL to `https://your-host/api/webhooks/paystack`. The route verifies the `x-paystack-signature` HMAC against `PAYSTACK_SECRET_KEY` before acting on `charge.success`. The browser callback remains as a fallback; both paths use the same idempotent confirmation logic.

## Gmail app password

1. Turn on **2-Step Verification** for the Google account.
2. Visit <https://myaccount.google.com/apppasswords> and generate an app password (label it "RAREHOOKS" or "Mail").
3. Set `GMAIL_USER` to the full Gmail address and `GMAIL_APP_PASSWORD` to the 16-character password (no spaces).
4. If either value is missing, the app still works: emails are printed to the server console (including reset codes). Nothing sensitive is sent back in an API response.

## Deployment (Render)

See [`DEPLOY.md`](DEPLOY.md) for the full checklist.

1. Create a **Web Service** pointing at the repository. Runtime: **Node**. Build command: `npm install`. Start command: `npm start`.
2. Add the environment variables above in the Render dashboard (there is no `.env` file on Render). Set `PAYSTACK_SECRET_KEY` to the live key and use your HTTPS origin for the payment callback.
3. `server.js` enables `app.set('trust proxy', true)`, so Express honors `X-Forwarded-*` headers from Render's reverse proxy. The payment initializer reads `x-forwarded-proto` (falling back to `req.protocol`) to build a correct `callback_url`. Use the public HTTPS URL everywhere. Point an uptime monitor at `/api/health`.
4. Run **one instance only** — see [Known limitations](#known-limitations). Images go to Supabase Storage, so no persistent local disk is required.
5. **Keep-alive workflow:** [`.github/workflows/updates.yml`](.github/workflows/updates.yml) runs on a `*/10 * * * *` cron (and on `workflow_dispatch`). Every 10 minutes it writes a fresh UTC timestamp into `updates.txt`, commits and pushes it (`contents: write` permission). This keeps the repository active and gives uptime monitors something to check; if your host suspends idle web processes, also poll your app's public URL with a health check.

## API endpoints

Admin requests use the `x-admin-token` header (a `?token=` query parameter is also accepted). Routes marked **Public** need no token. All `/api/order*` routes require an admin token because orders contain customer details.

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Liveness probe (uptime and server time). |
| `POST` | `/api/webhooks/paystack` | Paystack signature | Verify `charge.success` events and confirm orders. |
| `GET` | `/api/products` | Public | List products. Prices here are the server-side source of truth. |
| `POST` | `/api/contact` | Public | Save a contact inquiry. |
| `POST` | `/api/initialize-payment` | Public | Initialize a Paystack transaction; returns the authorization URL. |
| `GET` | `/api/verify-payment/:reference` | Public | Proxy Paystack transaction verification (read-only). |
| `POST` | `/api/create-order` | Public | Create a pending order with shipping details and items. |
| `POST` | `/api/confirm-payment` | Public | Verify the Paystack reference, mark the order paid, email a receipt. |
| `GET` | `/api/track-order?token=...` | Tracking token | Public order status lookup (no PII, no listing). |
| `GET` | `/api/order/:reference` | Admin token | Look up an order by order id or payment reference. |
| `PATCH` | `/api/order/:reference` | Admin token | Update an order's status / payment reference. |
| `GET` | `/api/orders` | Admin token | List all orders, newest first. |
| `POST` | `/api/admin/login` | Public | Exchange username/password for a session token. |
| `POST` | `/api/admin/forgot-password` | Public | Email a 6-digit reset code (valid 15 minutes). |
| `POST` | `/api/admin/reset-password` | Public | Redeem a code to reset the password of the admin account that owns the email. |
| `POST` | `/api/admin/logout` | Admin token | Discard the client session token. |
| `GET` | `/api/admin/session` | Admin token | Validate the current session and return the user. |
| `GET` / `POST` | `/api/admin/accounts` | Admin token | List / create admin accounts. |
| `PATCH` | `/api/admin/accounts/:id/password` | Admin token | Change your own password. |
| `POST` | `/api/admin/accounts/:id/reset-password` | Superadmin | Reset another account's password. |
| `DELETE` | `/api/admin/accounts/:id` | Superadmin | Delete an account (the master account is protected). |
| `GET` / `POST` | `/api/admin/products` | Admin token | List / create products. |
| `PATCH` / `DELETE` | `/api/admin/products/:id` | Admin token | Update / delete a product. |
| `GET` | `/api/admin/orders` | Admin token | List orders for the admin panel. |
| `PATCH` | `/api/admin/orders/:id` | Admin token | Update status, shipping status and admin notes. |
| `POST` | `/api/admin/orders/:id/cancel` | Admin token | Cancel a pending order and return reserved stock. |
| `GET` | `/api/admin/messages` | Admin token | List contact messages. |
| `PATCH` | `/api/admin/messages/:id/read` | Admin token | Mark a message as read. |
| `POST` | `/api/admin/upload` | Admin token | `multipart/form-data` image upload to Supabase Storage. Allowed: jpg, jpeg, png, webp, gif, avif; max 8 MB. |

Example admin call:

```bash
curl -H "x-admin-token: <token>" https://your-host/api/admin/products
```

## Admin usage

1. Open `/admin` and sign in with the master username (`master`) and the password from `ADMIN_PASSWORD` (or the hash in `ADMIN_PASSWORD_HASH`).
2. **Products** — add, edit and delete caps. Prices are stored in KES. Upload images with the image control; files are sent to `POST /api/admin/upload` and stored in Supabase's `store-images` bucket. Paste the returned public URL into the product's image field (or set `STORE_IMAGE_BASE_URL` for defaults).
3. **Orders** — see all orders newest first; update payment status, shipping status (`Pending`, `Shipped`, `Delivered`, …) and add admin notes. Cancel a pending order with **Cancel & Restock** to release its reserved units. Confirmation emails reflect these values.
4. **Messages** — read contact inquiries and mark them as read.
5. **Accounts** — create additional admins, change your own password, and (as superadmin) reset or delete other admins. The master account cannot be deleted.
6. **Forgot password** — request a code from the login screen using the admin account's email (`ADMIN_EMAIL` for the master account). With Gmail configured the code is emailed; without it, the code is printed in the server console. Codes are valid for 15–30 minutes, are tied to the current password, and allow at most 5 attempts per email/IP in 15 minutes.

## Security notes

- **Password hashing:** the master and admin passwords are stored as `scrypt:<saltHex>:<hashHex>` with a random per-password salt. Legacy 64-hex SHA-256 hashes remain valid and are transparently upgraded to scrypt after a successful login. Plaintext passwords are never persisted.
- **Rate limiting:** `utils/rateLimit.js` provides per-key, time-windowed limiters (`{ allowed, retryAfterMs }`) used to throttle login, forgot-password and contact submissions, limiting brute-force and abuse.
- **Server-side pricing:** `utils/pricing.js` resolves every cart item against the product catalog, ignores client-supplied prices, clamps quantities to integers `1..10`, and rejects unknown product ids. Totals cannot be manipulated from the browser.
- **Input validation & output escaping:** `utils/validate.js` trims and validates shipping/contact fields; `escapeHtml()` in `utils/security.js` escapes `& < > " '` and `safeUrl()` only allows valid `http(s)` URLs, preventing stored XSS and `javascript:`/data-URL injection in generated HTML and image fields.
- **Authorization:** `/api/admin/*` and `/api/order*` are gated by the `x-admin-token` session token; privileged account actions require the `superadmin` role. Sessions are HMAC-signed, expire after 24 hours, survive restarts, and embed a password fingerprint so changing a password invalidates old tokens. `POST /logout` discards the client's token.
- **Payments:** transaction status is re-verified with Paystack on the server before an order is marked paid. Paystack webhooks must pass an HMAC-SHA512 signature check. Confirmation is idempotent.
- **Stock:** checkout reserves stock synchronously before an order is saved; cancelling a pending order releases it immediately, and abandoned reservations expire automatically.
- **Reset codes:** 6-digit codes are HMAC-derived from the admin email, id, time window, password hash and session secret — no server-side storage, so they survive restarts and work across instances.
- **Headers/transport:** CORS is same-origin by default (`ALLOWED_ORIGINS` can widen it), no-store cache headers are set on pages/APIs while static assets are cacheable for one hour, and the Supabase service key is used only server-side.

## Known limitations

- **Single-instance deployment only.** The in-memory store in `db/store.js` is the source of truth and writes are synced to Supabase asynchronously. Running more than one server instance would give each instance a divergent copy; a restart reloads from Supabase (or seeds) and any writes not yet synced are lost.
- **Rate-limit counters are in-memory.** Login/forgot/reset/contact throttling is per process, so limits are not shared across instances (sessions and reset codes themselves are stateless).
- **Late payments after expiry.** If a customer pays after the reservation window and stock was released or sold, confirmation returns a refund message instead of silently creating an unfilled paid order. Admins can also cancel pending orders with **Cancel & Restock**.
- **Emails are best-effort and non-blocking.** Without Gmail credentials no real email is delivered; order confirmations and reset codes are only printed to the server console.
- **Hosting free tiers may sleep.** The 10-minute `updates.txt` workflow keeps repository activity visible, but pair it with an external health check if you need the web service itself to stay warm.

## Project structure

```text
.
├── server.js                    # Express app, public API routes, boot
├── routes/
│   ├── admin.js                 # /api/admin/* — auth, products, orders, messages, accounts, email
│   ├── orders.js                # /api/order* — order lookup/update
│   ├── payments.js              # Paystack initialize & verify
│   └── upload.js                # multipart image upload to Supabase Storage
├── utils/
│   ├── security.js              # hashPassword, verifyPassword, needsUpgrade, escapeHtml, safeUrl
│   ├── validate.js              # cleanString, validateShipping, validateContact
│   ├── pricing.js               # resolveItems (server-side totals)
│   ├── rateLimit.js             # createLimiter
│   ├── session.js               # signed, self-contained admin sessions
│   ├── resetCode.js             # stateless 6-digit reset codes
│   ├── reservation.js           # stock reservation expiry helper
│   ├── track.js                 # signed order-tracking tokens
│   └── paystack.js              # webhook signature verification
├── db/
│   ├── store.js                 # in-memory store + async Supabase sync
│   ├── supabase.js              # Supabase client (null when unconfigured)
│   └── migration.sql            # run once in the Supabase SQL Editor
├── tests/                       # node:test unit tests for utils/*
├── index.html                   # storefront
├── admin.html                   # admin panel
├── payment-success.html         # Paystack redirect / confirmation page
├── track-order.html             # public tokenized order tracking page
├── css/, js/                    # plain frontend assets
├── uploads/                     # static assets (product images live in Supabase Storage)
├── .github/workflows/updates.yml # 10-minute keep-alive commit
├── .env.example
└── package.json
```

Run `npm test` to execute the unit tests in `tests/`. They import the `utils/` modules directly and use only Node built-ins, so no test-only dependencies are needed.
