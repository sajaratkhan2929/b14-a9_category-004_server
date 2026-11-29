import { MongoClient, ServerApiVersion, type Db } from "mongodb";
import { env } from "./env.js";
import type { BookingDoc, ServiceDoc, TransactionDoc, UserDoc } from "../types/index.js";

const client = new MongoClient(env.mongodbUri, {
  serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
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
  await database
    .collection("transactions")
    .createIndex({ stripeSessionId: 1 }, { unique: true });
}