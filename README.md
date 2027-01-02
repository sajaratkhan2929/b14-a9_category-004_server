# WedPlan: Wedding Planning Platform — Server

WedPlan's REST API is built with Express, TypeScript, and MongoDB. It handles service listings, bookings, admin operations, authentication-token verification, and Stripe subscriptions.

- **Live API:** https://b14-a9-category-004-server.vercel.app
- **Live website:** https://b14-a9-category-004-client.vercel.app
- **Client repository:** https://github.com/sajaratkhan2929/wedPlan
- **Server repository:** https://github.com/sajaratkhan2929/wedPlan_server

## Features

- Verify Better Auth JWTs through the client's JWKS endpoint.
- Enforce role-based access for admins, vendors, and customers; read role and blocked status from the database.
- Check resource ownership on protected updates and deletes.
- Validate request payloads with Zod.
- Provide public service listing with search, category/location filters, sorting, and pagination.
- Enforce the Free plan limit of 3 active services and unlimited active services for Premium vendors.
- Prevent duplicate booking requests and enforce one-time accept/reject actions.
- Allow customers to cancel pending booking requests.
- Provide admin statistics, user blocking/unblocking, service moderation, and read-only transaction views.
- Integrate Stripe Checkout with signature-verified webhooks; Premium access changes only after verified Stripe events.

## Technology Stack

Node.js, Express, TypeScript (ES modules), MongoDB, Zod, jose, Stripe, and Vercel.

## Getting Started

### Prerequisites
- Node.js (use a current supported LTS release)
- npm
- MongoDB connection string
- Stripe test credentials for local payment testing

### Installation

```bash
git clone https://github.com/sajaratkhan2929/wedPlan_server.git
cd wedPlan_server
npm install
```

Copy `.env.example` to `.env` and fill in the values. Never commit real credentials.

### Environment Variables

| Variable | Description |
|---|---|
| `PORT` | API port; defaults to `5000` |
| `NODE_ENV` | `development` or `production` |
| `CLIENT_URL` | Exact client origin, used for CORS and token issuer checks |
| `MONGODB_URI` | MongoDB connection string |
| `DB_NAME` | MongoDB database name |
| `STRIPE_SECRET_KEY` | Stripe secret key (use a test key for local testing) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret |
| `ADMIN_EMAIL` | Email of the account promoted by the admin seed script |

### Run Locally

```bash
npm run dev
```

The API runs at `http://localhost:5000`.

### Build and Start

```bash
npm run build
npm start
```

### Create the Admin Account

Sign up on the client using the intended admin email, set `ADMIN_EMAIL` in `.env`, then run:

```bash
npm run seed:admin
```

### Test Stripe Webhooks Locally

Install the Stripe CLI and forward the relevant events:

```bash
stripe listen --forward-to http://127.0.0.1:5000/api/payments/webhook --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_failed,customer.subscription.updated,customer.subscription.deleted
```

## Required Application URLs

- **Stripe webhook endpoint:** `https://b14-a9-category-004-server.vercel.app/api/payments/webhook`
- **Webhook events:** `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_failed`, `customer.subscription.updated`, and `customer.subscription.deleted`.
- **Token verification keys:** `{CLIENT_URL}/api/auth/jwks`

## API Overview

| Area | Routes |
|---|---|
| Public | `GET /api/services`, `GET /api/services/locations`, `GET /api/services/:id` |
| Customer | `/api/bookings` |
| Vendor | `/api/vendor/services`, `/api/vendor/bookings`, `/api/payments/*` |
| Admin | `/api/admin/stats`, `/api/admin/users`, `/api/admin/services`, `/api/admin/transactions` |

## Deployment

The API is deployed on Vercel as a serverless function (the `api/index.js` entry point wraps the compiled Express app). Configure all server environment variables in the Vercel project settings, including the exact production `CLIENT_URL`, MongoDB connection details, and Stripe secrets. Configure the Stripe webhook in the Stripe dashboard to use the endpoint above, then redeploy after changing environment variables.

Never commit `.env` files, API keys, database credentials, or webhook secrets.
