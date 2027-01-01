# ClipPay

ClipPay is a small Node.js starter for clip submissions, manual review, earnings, and withdrawal requests. User accounts and the ledger are stored in SQLite on the server. Nigerian bank account names are verified with Paystack before a withdrawal request is accepted.

## Run locally

Requires Node.js 22.5 or later.

```sh
npm test
npm start
```

Open `http://localhost:3000`. New accounts use an email address and a password of at least 12 characters. The password is stored as a salted scrypt hash; the browser receives only an HttpOnly session cookie.

The development server binds to `127.0.0.1` by default. When running behind a hosting platform or container proxy, set `HOST=0.0.0.0` and terminate HTTPS at a trusted reverse proxy.

## Container deployment

The included Docker image runs as the unprivileged `node` user, exposes a database-backed `/api/healthz` readiness check, and stores SQLite data at `/app/data/clippay.sqlite`. Build it with `docker build -t clippay:staging .`. Copy `.env.example` to a private `.env` file; generate a key with `openssl rand -base64 32`, then fill `CLIPPAY_PII_KEY` and `PAYSTACK_SECRET_KEY` with that key and your Paystack test secret. Never commit or share `.env`. On a server with a trusted HTTPS reverse proxy, run:

```sh
docker run -d --name clippay --restart unless-stopped \
  --mount source=clippay-data,target=/app/data \
  --env-file .env \
  -p 127.0.0.1:3000:3000 \
  clippay:staging
```

The container binds internally to `0.0.0.0:3000`; the host port is restricted to loopback for the HTTPS proxy. Back up the `clippay-data` volume and the encryption key securely. Do not expose the container directly to the internet, use ephemeral storage, or configure live Paystack transfers in staging.

To enable encrypted bank details for withdrawal requests, create a local `.env` file (it is ignored by Git) and add a fresh 32-byte key:

```sh
cp .env.example .env
openssl rand -base64 32
```

Paste the generated value into `CLIPPAY_PII_KEY` in `.env`. Add the Paystack test secret to `PAYSTACK_SECRET_KEY` to enable provider-backed bank verification and test transfers. If either key is absent, payout features remain disabled. Keep a secure backup of the encryption key: encrypted payout details cannot be recovered if it is lost.

## Paystack test transfers

Configure test-mode credentials only in the server environment:

```dotenv
PAYSTACK_SECRET_KEY=sk_test_your_test_secret
CLIPPAY_PII_KEY=your_base64_32_byte_encryption_key
```

Never put the Paystack secret key in browser code, commit it, or share it in chat. Restart the server after configuring it. Users can select a Nigerian bank, resolve their account name with Paystack, and submit payout requests. Each request reserves its amount in the ledger.

In the Paystack dashboard, configure the webhook URL as `https://<your-host>/api/webhooks/paystack`. The endpoint verifies Paystack's `x-paystack-signature` against the raw request body. A signed `transfer.success` marks a payout paid; a signed `transfer.failed` or `transfer.reversed` refunds the reserved amount once. The integration handles Paystack transfer OTP challenges in the admin queue.

An admin starts each transfer from the review queue. Paystack must have transfer capability and sufficient funds in its balance; test keys should be used to verify account resolution, OTP handling, and signed success/failure webhooks before live use. A network timeout while starting a transfer intentionally leaves it processing—check the Paystack dashboard rather than retrying, to avoid duplicate disbursements.

Live transfers are blocked unless both `NODE_ENV=production` and `PAYSTACK_LIVE_TRANSFERS=true` are set. Production must be served over HTTPS so session cookies are Secure. The webhook must also be configured at the public HTTPS address.

Create an account for the person who will review clips and process payouts, then grant its admin role from the server:

```sh
npm run make-admin -- reviewer@example.com
```

Only an admin can see the review queue. Clip approval requires entering the view count independently verified on TikTok. Earnings are credited once, based on the verified count. A withdrawal reserves its amount immediately; rejecting a pending request or receiving a signed Paystack failure/reversal refunds that reservation. With no Paystack key configured, the admin queue offers a manual-payment recording path instead.

## Before public launch

- Put the app behind HTTPS and set `NODE_ENV=production` so session cookies are Secure. Do not expose the server directly without TLS.
- Configure and verify email ownership, password reset, account recovery, admin MFA, audit retention, backups, and abuse/fraud controls before accepting public users.
- The Paystack transfer integration has not been tested with this account's Paystack credentials or deployed. Do not enable live transfers until test-mode verification, webhook delivery, provider reconciliation, and operational controls have been confirmed.
- Verify social-platform views manually. A user-provided number is only a claim, never proof.
- Set a persistent, access-controlled location for the SQLite database. Do not run multiple instances against a local SQLite file on ephemeral hosting.

This starter has not been deployed publicly; it is not financial, legal, or compliance advice.
