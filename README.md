# WedPlan: Wedding Planning Platform (Server)

REST API for WedPlan, built with Express, TypeScript and MongoDB. It handles services, bookings, admin tools, JWT verification and Stripe subscriptions.

- **Live API:** https://b14-a9-category-004-server.vercel.app
- **Live site:** https://b14-a9-category-004-client.vercel.app
- **Client repository:** https://github.com/sajaratkhan2929/b14-a9_category-004_client
- **Server repository:** https://github.com/sajaratkhan2929/b14-a9_category-004_server

## Important Features

- JWT verification middleware (tokens issued by Better Auth, verified through its JWKS endpoint)
- Role-based middleware for admin, vendor and customer, with role and blocked status always read from the database
- Ownership checks on every update and delete, with 401 and 403 responses
- Request validation with Zod
- Services API: public listing with search, category and location filters, price sorting and pagination
- Free plan limit of 3 active services, unlimited for Premium vendors
- Bookings: duplicate request prevention, one-time accept/reject, customer cancellation of pending requests
- Admin API: stats, user block and unblock, service review, read-only transactions
- Stripe Checkout (test mode) with a signature-verified webhook. Premium is activated only by verified webhook events

## Technology Stack

Node.js, Express, TypeScript (ES modules), MongoDB, Zod, jose, Stripe, Vercel

## Installation

```bash
git clone https://github.com/sajaratkhan2929/b14-a9_category-004_server.git
cd b14-a9_category-004_server
npm install
```

Copy `.env.example` to `.env` and fill in the values (see below).

## How to Run Locally

```bash
npm run dev
```

The API runs on `http://localhost:5000`. Production build:

```bash
npm run build
npm start
```

Create the admin account: sign up on the client with the admin email, set `ADMIN_EMAIL` in `.env`, then run:

```bash
npm run seed:admin
```

For Stripe webhooks locally, install the Stripe CLI and run:

```bash
stripe listen --forward-to http://127.0.0.1:5000/api/payments/webhook --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_failed,customer.subscription.updated,customer.subscription.deleted
```

## Environment Variables

Create `.env` (never commit it):

| Variable                |          Description          |
|-------------------------|-------------------------------|
| `PORT`                  | Server port, default `5000`   |
| `NODE_ENV`              | `development` or `production` |
| `CLIENT_URL`            | Exact client URL, used for CORS and token issuer checks |
| `MONGODB_URI`           |   MongoDB connection string   |
| `DB_NAME`               | Database name, for example `wedplan` |
| `STRIPE_SECRET_KEY`     | Stripe secret key (`sk_test_...`) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (`whsec_...`) |
| `ADMIN_EMAIL`           | Email of the account promoted by `npm run seed:admin` |

## Required Application URLs

- Stripe webhook endpoint: `https://b14-a9-category-004-server.vercel.app/api/payments/webhook`
  - Events: `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`
- Token verification keys: `{CLIENT_URL}/api/auth/jwks`

## API Overview

|         Area                  |                Endpoints        |
|-------------------------------|-----------------------------------------------------------------------------|
|         Public                | `GET /api/services`, `GET /api/services/locations`, `GET /api/services/:id` |
|         Customer              | `/api/bookings` |
|         Vendor                | `/api/vendor/services`, `/api/vendor/bookings`, `/api/payments/*` |
|         Admin                 | `/api/admin/stats`, `/api/admin/users`, `/api/admin/services`, `/api/admin/transactions` |

## Deployment

Deployed on Vercel as a serverless function (`api/index.js` wraps the compiled app). Set all environment variables in the Vercel project settings, then redeploy.