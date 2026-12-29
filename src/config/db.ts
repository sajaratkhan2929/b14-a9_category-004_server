import { MongoClient, ServerApiVersion, type ClientSession, type Db } from "mongodb";
import { env } from "./env.js";
import type { BookingDoc, ServiceDoc, TransactionDoc, UserDoc } from "../types/index.js";

const client = new MongoClient(env.mongodbUri, {
  serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
  serverSelectionTimeoutMS: 10000,
  connectTimeoutMS: 10000,
  maxPoolSize: 5,
  minPoolSize: 0,
  maxIdleTimeMS: 5000,
});

let db: Db | null = null;

export async function connectDB(): Promise<Db> {
  if (db) return db;
  await client.connect();
  db = client.db(env.dbName);
  await createIndexes(db);
  console.log(`MongoDB connected: ${env.dbName}`);
  return db;
}

export async function withVendorServiceLock<T>(
  vendorId: import("mongodb").ObjectId,
  operation: (session: ClientSession, vendor: UserDoc) => Promise<T>,
): Promise<T> {
  const session = client.startSession();
  let result!: T;

  try {
    await session.withTransaction(async () => {
      // This write serializes service-limit checks for the same vendor.
      // Concurrent transactions contend on this user document and retry.
      await collections.users().updateOne(
        { _id: vendorId },
        { $inc: { serviceLimitVersion: 1 } },
        { session },
      );
      const vendor = await collections.users().findOne({ _id: vendorId }, { session });
      if (!vendor) throw new Error("Vendor account not found");

      result = await operation(session, vendor);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function getDb(): Db {
  if (!db) throw new Error("Database not connected. Call connectDB() first.");
  return db;
}

export const collections = {
  users: () => getDb().collection<UserDoc>("users"),
  services: () => getDb().collection<ServiceDoc>("services"),
  bookings: () => getDb().collection<BookingDoc>("bookings"),
  transactions: () => getDb().collection<TransactionDoc>("transactions"),
};

async function createIndexes(database: Db): Promise<void> {
  await database.collection("services").createIndexes([
    { key: { status: 1, isActive: 1 } },
    { key: { vendorId: 1 } },
    { key: { category: 1 } },
  ]);
  await database.collection("bookings").createIndexes([
    { key: { customerId: 1 } },
    { key: { vendorId: 1 } },
    { key: { serviceId: 1, eventDate: 1 } },
  ]);
  // Only pending/accepted bookings carry this key. The unique sparse index
  // prevents simultaneous duplicate requests without changing legacy records.
  await database.collection("bookings").createIndex(
    { activeBookingKey: 1 },
    { unique: true, sparse: true, name: "unique_active_booking_key" },
  );
  await database
    .collection("transactions")
    .createIndex({ stripeSessionId: 1 }, { unique: true });
}