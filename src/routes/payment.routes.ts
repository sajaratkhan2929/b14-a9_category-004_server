import { Router } from "express";
import { ObjectId } from "mongodb";
import { collections } from "../config/db.js";
import { env } from "../config/env.js";
import { stripe } from "../config/stripe.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import type { TransactionDoc } from "../types/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { FREE_SERVICE_LIMIT, PREMIUM_CURRENCY, PREMIUM_PRICE_CENTS, isPremium } from "../utils/plan.js";

const router = Router();

// Every route below needs a valid token AND the vendor role.
router.use(verifyToken, requireRole("vendor"));

// GET /api/payments/subscription - my current plan and the Premium price
router.get("/subscription", asyncHandler(async (req, res) => {
  const user = req.user!;
  const vendorId = new ObjectId(user.id);
  const [vendor, existingPosts] = await Promise.all([
    collections.users().findOne({ _id: vendorId, role: "vendor" }),
    collections.services().countDocuments({ vendorId }),
  ]);
  if (!vendor) {
    res.status(404).json({ success: false, message: "Vendor account not found" });
    return;
  }
  const postsUsed = Math.max(vendor.servicePostCount ?? 0, existingPosts);
  const premium = isPremium(vendor);
  res.json({
    success: true,
    data: {
      plan: premium ? "premium" : "free",
      expiresAt: vendor.subscriptionExpiresAt ?? null,
      price: PREMIUM_PRICE_CENTS / 100,
      currency: PREMIUM_CURRENCY,
      servicePostsUsed: postsUsed,
      servicePostLimit: premium ? null : FREE_SERVICE_LIMIT,
      canPostService: premium || postsUsed < FREE_SERVICE_LIMIT,
    },
  });
}));

// POST /api/payments/checkout-session - start a Premium checkout
router.post(
  "/checkout-session",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const vendorId = new ObjectId(user.id);
    const lockTime = new Date();
    const staleLockBefore = new Date(lockTime.getTime() - 10 * 60 * 1000);

    // Acquire a short per-vendor lock so rapid/double clicks cannot create
    // multiple Checkout Sessions before the first transaction is inserted.
    const lock = await collections.users().updateOne(
      {
        _id: vendorId,
        role: "vendor",
        $or: [
          { checkoutSessionLockAt: { $exists: false } },
          { checkoutSessionLockAt: null },
          { checkoutSessionLockAt: { $lt: staleLockBefore } },
        ],
      },
      { $set: { checkoutSessionLockAt: lockTime } },
    );

    if (lock.modifiedCount !== 1) {
      res.status(409).json({
        success: false,
        message: "A checkout is already being started. Please wait a moment and try again.",
      });
      return;
    }

    try {
      // Always use the current database subscription state, not a potentially
      // stale JWT snapshot, when deciding whether Premium checkout is allowed.
      const currentVendor = await collections.users().findOne(
        { _id: vendorId, role: "vendor" },
      );
      if (!currentVendor) {
        res.status(404).json({ success: false, message: "Vendor account not found" });
        return;
      }
      if (isPremium(currentVendor)) {
        res.status(409).json({ success: false, message: "You already have an active Premium plan" });
        return;
      }

      // Reuse an existing open checkout, and never create another subscription
      // while a previous payment is still completing or awaiting its webhook.
      const pendingTransactions = await collections.transactions()
        .find({ vendorId, status: "pending" })
        .sort({ createdAt: -1 })
        .limit(10)
        .toArray();

      for (const pending of pendingTransactions) {
        const existingSession = await stripe.checkout.sessions.retrieve(pending.stripeSessionId);
        if (existingSession.status === "expired") {
          await collections.transactions().updateOne(
            { _id: pending._id, status: "pending" },
            { $set: { status: "expired" } },
          );
          continue;
        }

        if (existingSession.status === "open" && existingSession.url) {
          res.json({ success: true, url: existingSession.url });
          return;
        }

        // A completed session may be paid while the webhook is still retrying.
        // Fail closed rather than creating a duplicate subscription.
        res.status(409).json({
          success: false,
          message: "Your previous payment is being confirmed. Please refresh your plan status shortly.",
        });
        return;
      }

      // The vendor is always the logged-in user, never an ID sent by the client.
      const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer_email: user.email,
      client_reference_id: user.id,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: PREMIUM_CURRENCY,
            unit_amount: PREMIUM_PRICE_CENTS,
            recurring: { interval: "month" },
            product_data: { name: "WedPlan Premium (Vendor)" },
          },
        },
      ],
      subscription_data: { metadata: { vendorId: user.id } },
      success_url: `${env.clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.clientUrl}/payment/cancel`,
    });

    if (!session.url) {
      res.status(502).json({ success: false, message: "Could not start checkout" });
      return;
    }

    const transaction: TransactionDoc = {
      vendorId: new ObjectId(user.id),
      plan: "premium",
      amount: PREMIUM_PRICE_CENTS / 100,
      currency: PREMIUM_CURRENCY,
      stripeSessionId: session.id,
      status: "pending",
      createdAt: new Date(),
    };
      await collections.transactions().insertOne(transaction);

      res.json({ success: true, url: session.url });
    } finally {
      await collections.users().updateOne(
        { _id: vendorId },
        { $unset: { checkoutSessionLockAt: "" } },
      );
    }
  }),
);

// GET /api/payments/session-status?session_id=cs_...
// Used by the Payment Success page. It only READS the status from our database.
// Premium is activated by the verified webhook, never by this redirect.
router.get(
  "/session-status",
  asyncHandler(async (req, res) => {
    const sessionId = String(req.query.session_id ?? "");
    if (!sessionId.startsWith("cs_")) {
      res.status(400).json({ success: false, message: "Invalid session ID" });
      return;
    }

    const transaction = await collections.transactions().findOne({
      stripeSessionId: sessionId,
      vendorId: new ObjectId(req.user!.id), // vendors can only see their own payments
    });
    if (!transaction) {
      res.status(404).json({ success: false, message: "Payment not found" });
      return;
    }

    res.json({
      success: true,
      data: {
        status: transaction.status, // pending until the webhook confirms it
        plan: transaction.plan,
        amount: transaction.amount,
        currency: transaction.currency,
      },
    });
  }),
);

// GET /api/payments/history - my own payments only
router.get(
  "/history",
  asyncHandler(async (req, res) => {
    const data = await collections
      .transactions()
      .find(
        { vendorId: new ObjectId(req.user!.id) },
        { projection: { plan: 1, amount: 1, currency: 1, status: 1, createdAt: 1 } },
      )
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    res.json({ success: true, data });
  }),
);

export default router;