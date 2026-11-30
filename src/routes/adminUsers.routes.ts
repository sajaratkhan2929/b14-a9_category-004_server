import { Router } from "express";
import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import { collections } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { blockBody } from "../schemas/admin.schema.js";
import type { UserDoc } from "../types/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { validationMessage } from "../utils/validationMessage.js";

const router = Router();

router.use(verifyToken, requireRole("admin"));

const listQuery = z.object({
  search: z.string().trim().optional(),
  role: z.enum(["admin", "vendor", "customer"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

// Only safe fields are ever returned.
const projection = {
  name: 1,
  email: 1,
  image: 1,
  role: 1,
  isBlocked: 1,
  businessName: 1,
  subscriptionPlan: 1,
  subscriptionExpiresAt: 1,
  createdAt: 1,
};

// GET /api/admin/users?search=&role=&page=&limit=
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid query parameters" });
      return;
    }
    const { search, role, page, limit } = parsed.data;

    const filter: Filter<UserDoc> = {};
    if (role) filter.role = role;
    if (search) {
      const pattern = escapeRegex(search);
      filter.$or = [
        { name: { $regex: pattern, $options: "i" } },
        { email: { $regex: pattern, $options: "i" } },
      ];
    }

    const [data, total] = await Promise.all([
      collections
        .users()
        .find(filter, { projection })
        .sort({ createdAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
      collections.users().countDocuments(filter),
    ]);

    res.json({
      success: true,
      data,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  }),
);

// GET /api/admin/users/:id - user details with activity counts
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid user ID" });
      return;
    }

    const user = await collections.users().findOne({ _id: new ObjectId(id) }, { projection });
    if (!user) {
      res.status(404).json({ success: false, message: "User not found" });
      return;
    }

    const stats: Record<string, number> = {};
    if (user.role === "vendor") {
      stats.services = await collections.services().countDocuments({ vendorId: user._id });
      stats.bookingRequests = await collections.bookings().countDocuments({ vendorId: user._id });
    } else if (user.role === "customer") {
      stats.bookings = await collections.bookings().countDocuments({ customerId: user._id });
    }

    res.json({ success: true, data: { ...user, stats } });
  }),
);

// PATCH /api/admin/users/:id/block - block or unblock a user
router.patch(
  "/:id/block",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid user ID" });
      return;
    }

    const parsed = blockBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: validationMessage(parsed.error) });
      return;
    }

    const target = await collections.users().findOne({ _id: new ObjectId(id) });
    if (!target) {
      res.status(404).json({ success: false, message: "User not found" });
      return;
    }
    if (target._id.toString() === req.user!.id) {
      res.status(400).json({ success: false, message: "You cannot block your own account" });
      return;
    }
    if (target.role === "admin") {
      res.status(403).json({ success: false, message: "Admin accounts cannot be blocked" });
      return;
    }

    const { isBlocked } = parsed.data;
    await collections.users().updateOne({ _id: target._id }, { $set: { isBlocked } });
    res.json({ success: true, message: isBlocked ? "User blocked" : "User unblocked" });
  }),
);

export default router;