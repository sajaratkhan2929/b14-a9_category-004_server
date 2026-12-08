import "dotenv/config";
import { MongoClient } from "mongodb";

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!uri) throw new Error("MONGODB_URI is not set in .env");
  if (!email) throw new Error("Set ADMIN_EMAIL in .env first");

  const client = new MongoClient(uri);
  try {
    await client.connect();
    const users = client.db(process.env.DB_NAME ?? "wedplan").collection("users");
    const result = await users.updateOne(
      { email },
      { $set: { role: "admin", isBlocked: false } },
    );
    if (result.matchedCount === 0) {
      throw new Error(`No account found for ${email}. Sign up on the client first.`);
    }
    console.log(`${email} is now an admin.`);
  } finally {
    await client.close();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});