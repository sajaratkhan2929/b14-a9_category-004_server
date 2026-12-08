import app from "../dist/app.js";
import { connectDB } from "../dist/config/db.js";

// Stripe signature checks need the raw body, so stop Vercel from parsing it first.
export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  await connectDB();
  return app(req, res);
}