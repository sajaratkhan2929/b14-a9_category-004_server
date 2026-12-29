import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { collections } from "../config/db.js";
import { env } from "../config/env.js";
import { stripe } from "../config/stripe.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// The location of the billing period end differs between Stripe API versions.
function periodEnd(subscription: Stripe.Subscription): Date {
  const item = subscription.items.data[0] as unknown as { current_period_end?: number };
  const legacy = subscription as unknown as { current_period_end?: number };
  const seconds = item?.current_period_end ?? legacy.current_period_end;
  return seconds ? new Date(seconds * 1000) : new Date(Date.now() + 31 * DAY_MS);
}

async function setPremium(vendorId: ObjectId, expiresAt: Date): Promise<void> {
  const result = await collections
    .users()
    .updateOne(
      { _id: vendorId, role: "vendor" },
      { $set: { subscriptionPlan: "premium", subscriptionExpiresAt: expiresAt } },
    );

  if (result.matchedCount === 0) {
    throw new Error(`Premium subscription vendor not found: ${vendorId.toString()}`);
  }
}

async function setFree(vendorId: ObjectId): Promise<void> {
  await collections
    .users()
    .updateOne(
      { _id: vendorId, role: "vendor" },
      { $set: { subscriptionPlan: "free", subscriptionExpiresAt: null } },
    );
}

async function handleEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
       case "checkout.session.completed": {
      const session = event.data.object;
      
      if (session.payment_status !== "paid") return;

      const transaction = await collections
        .transactions()
        .findOne({ stripeSessionId: session.id });
      
      // The checkout session can complete before its transaction insert becomes visible.
      // Return 500 so Stripe retries instead of acknowledging and losing the payment event.
      if (!transaction) {
        throw new Error(`Transaction not found for completed Stripe session: ${session.id}`);
      }
      

      const subscriptionId =
        typeof session.subscription === "string" ? session.subscription : session.subscription?.id;

      await collections.transactions().updateOne(
        { _id: transaction._id },
        {
          $set: {
            status: "paid",
            stripeSubscriptionId: subscriptionId,
            ...(session.amount_total != null && { amount: session.amount_total / 100 }),
            ...(session.currency && { currency: session.currency }),
          },
        },
      );

      const expiresAt = subscriptionId
        ? periodEnd(await stripe.subscriptions.retrieve(subscriptionId))
        : new Date(Date.now() + 31 * DAY_MS);
      await setPremium(transaction.vendorId, expiresAt);
      return;
    }

    case "checkout.session.expired": {
      await collections
        .transactions()
        .updateOne(
          { stripeSessionId: event.data.object.id, status: "pending" },
          { $set: { status: "expired" } },
        );
      return;
    }

    case "checkout.session.async_payment_failed": {
      await collections
        .transactions()
        .updateOne(
          { stripeSessionId: event.data.object.id, status: "pending" },
          { $set: { status: "failed" } },
        );
      return;
    }

    // Renewals, cancellations and failed renewals all arrive as subscription events.
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscription = event.data.object;
      const vendorId = subscription.metadata?.vendorId;
      if (!vendorId || !ObjectId.isValid(vendorId)) return;

      const stillValid =
        event.type === "customer.subscription.updated" &&
        ["active", "trialing", "past_due"].includes(subscription.status);

      if (stillValid) {
        await setPremium(new ObjectId(vendorId), periodEnd(subscription));
      } else {
        await setFree(new ObjectId(vendorId));
      }
      return;
    }

    default:
      return;
  }
}

// POST /api/payments/webhook - needs the RAW body, so it is mounted before express.json()
export async function stripeWebhookHandler(req: Request, res: Response): Promise<void> {
  const signature = req.headers["stripe-signature"];
  if (typeof signature !== "string") {
    res.status(400).send("Missing Stripe signature");
    return;
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, env.stripeWebhookSecret);
  } catch {
    res.status(400).send("Invalid Stripe signature");
    return;
  }

  try {
    await handleEvent(event);
    res.json({ received: true });
  } catch (error) {
    console.error("Webhook handling failed:", error);
    res.status(500).json({ received: false }); // Stripe will retry
  }
}
