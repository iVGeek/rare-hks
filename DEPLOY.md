# Deploy checklist (Render + Supabase + Paystack)

## 1. Supabase
- Create a project and run `db/migration.sql` in SQL Editor (safe to re-run).
- Create a **public** Storage bucket named `store-images`.
- Copy Project URL -> `SUPABASE_URL` and service role key -> `SUPABASE_SERVICE_KEY`.

## 2. Environment variables
Set these in Render (or your host):

- `PORT` (Render sets this automatically)
- `ADMIN_PASSWORD` (strong password) and `ADMIN_EMAIL`
- `SESSION_SECRET` (long random value)
- `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`
- `PAYSTACK_SECRET_KEY` (`sk_live_...` in production)
- `GMAIL_USER`, `GMAIL_APP_PASSWORD` (for order/reset emails)
- `PUBLIC_BASE_URL` (e.g. `https://your-app.onrender.com`)
- `ALLOWED_ORIGINS` (same value as public URL, comma-separated if needed)

## 3. Paystack
- Set webhook URL to `https://<your-host>/api/webhooks/paystack`.
- Use live secret key in production.
- Confirm callback/redirect works (`/payment-success.html`).

## 4. Render
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/api/health`
- Use **one instance** unless you rely on the Supabase RPC stock functions and accept per-process rate limits.

## 5. Smoke test after deploy
- `GET /api/health` returns `{ "status": true }`
- Storefront loads and products render
- Admin login works at `/admin`
- Test checkout with Paystack test key, then switch to live key
- Confirm webhook delivery in Paystack dashboard
- Place/cancel an order and confirm stock returns

## Notes
- `npm run check` runs syntax checks + unit tests.
- `npm run check:env` warns about missing production env vars locally.
- The old 10-minute timestamp workflow was removed; use a real uptime monitor.