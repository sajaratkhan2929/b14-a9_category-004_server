import type { ObjectId } from "mongodb";

export type UserRole = "admin" | "vendor" | "customer";
export type SubscriptionPlan = "free" | "premium";

export const SERVICE_CATEGORIES = [
  "Photography & Videography",
  "Wedding Venues",
  "Decoration & Florist",
  "Catering Services",
  "Makeup & Styling",
  "Wedding Fashion",
] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export type ServiceStatus = "pending" | "approved" | "rejected";

export interface ServiceDoc {
  _id?: ObjectId;
  vendorId: ObjectId;
  serviceName: string;
  category: ServiceCategory;
  description: string;
  price: number;
  location: string;
  images: string[];
  status: ServiceStatus; // admin review state
  isActive: boolean; // vendor-controlled availability
  createdAt: Date;
}

export type BookingStatus = "pending" | "accepted" | "rejected" | "cancelled";

export interface BookingDoc {
  _id?: ObjectId;
  serviceId: ObjectId;
  vendorId: ObjectId;
  customerId: ObjectId;
  eventDate: Date;
  eventLocation: string;
  message?: string;
  status: BookingStatus;
  activeBookingKey?: string;
  createdAt: Date;
}

export type TransactionStatus = "pending" | "paid" | "failed" | "expired";

export interface TransactionDoc {
  _id?: ObjectId;
  vendorId: ObjectId;
  plan: SubscriptionPlan;
  amount: number;
  currency: string;
  stripeSessionId: string;
  stripeSubscriptionId?: string;
  status: TransactionStatus;
  createdAt: Date;
}

export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  role: UserRole;
  isBlocked: boolean;
  businessName?: string;
  subscriptionPlan: SubscriptionPlan;
  subscriptionExpiresAt?: Date | null;
  serviceLimitVersion?: number;
  servicePostCount?: number;
  checkoutSessionLockAt?: Date | null;
  createdAt: Date;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  subscriptionPlan: SubscriptionPlan;
  subscriptionExpiresAt?: Date | null;
}