import type { AuthUser } from "../types/index.js";

export const FREE_SERVICE_LIMIT = 3;
export const PREMIUM_PRICE_CENTS = 1500; // $15.00 per month
export const PREMIUM_CURRENCY = "usd";

export function isPremium(user: AuthUser): boolean {
  if (user.subscriptionPlan !== "premium") return false;
  if (!user.subscriptionExpiresAt) return true;
  return new Date(user.subscriptionExpiresAt) > new Date();
}