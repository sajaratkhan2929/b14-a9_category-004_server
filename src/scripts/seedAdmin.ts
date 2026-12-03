import { connectDB, collections } from "../config/db.js";

async function seedAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) {
    throw new Error("Set ADMIN_EMAIL in .env to the email of the account to promote");
  }

  await connectDB();

  const user = await collections.users().findOne({ email });
  if (!user) {
    throw new Error(
      `No account found for ${email}. Sign up with this email on the site first, then run this script again.`,
    );
  }
  if (user.role === "admin") {
    console.log(`${email} is already an admin.`);
    return;
  }

  await collections.users().updateOne({ _id: user._id }, { $set: { role: "admin", isBlocked: false } });
  console.log(`${email} is now an admin.`);
}

seedAdmin()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });