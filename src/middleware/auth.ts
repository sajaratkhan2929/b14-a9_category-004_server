import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { env } from "../config/env.js";
import { collections } from "../config/db.js";
import "../types/express.js";

// Better Auth (running in the Next.js client) publishes its public keys here.
const jwks = createRemoteJWKSet(new URL(`${env.clientUrl}/api/auth/jwks`));

export async function verifyToken(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return;
  }

  try {
    const token = header.slice("Bearer ".length).trim();
    if (!token) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    // Verify signature, issuer, audience, and expiry against Better Auth's public JWKS.
    const { payload } = await jwtVerify(token, jwks, {
      issuer: env.clientUrl,
      audience: env.clientUrl,
    });

    const userId = payload.sub;
    if (!userId || !ObjectId.isValid(userId)) {
      res.status(401).json({ success: false, message: "Invalid token" });
      return;
    }

    // Role and blocked status always come from the database, never the token.
    const user = await collections.users().findOne({ _id: new ObjectId(userId) });
    if (!user) {
      res.status(401).json({ success: false, message: "User not found" });
      return;
    }
    if (user.isBlocked) {
      res.status(403).json({ success: false, message: "Your account is blocked" });
      return;
    }

    req.user = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      subscriptionPlan: user.subscriptionPlan ?? "free",
      subscriptionExpiresAt: user.subscriptionExpiresAt,
    };
    next();
  } catch (error) {
    // Do not leak token or verification details to the client.
    console.warn("JWT verification failed:", error instanceof Error ? error.message : "Unknown error");
    res.status(401).json({ success: false, message: "Invalid or expired token" });
  }
}