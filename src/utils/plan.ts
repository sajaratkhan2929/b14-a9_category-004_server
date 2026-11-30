import type { AuthUser } from "../types/index.js";

export const FREE_SERVICE_LIMIT = 3;

export function isPremium(user: AuthUser): boolean {
  if (user.subscriptionPlan !== "premium") return false;
  if (!user.subscriptionExpiresAt) return true;
  return new Date(user.subscriptionExpiresAt) > new Date();
}