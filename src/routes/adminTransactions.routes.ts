import { Router } from "express";
import { type Document } from "mongodb";
import { z } from "zod";
import { collections } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

router.use(verifyToken, requireRole("admin"));

const listQuery = z.object({
  status: z.enum(["pending", "paid", "failed", "expired"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

// GET /api/admin/transactions?status=&page=&limit=
// Read-only on purpose: there is no route that can change a payment record.
// Only the verified Stripe webhook creates or updates transactions.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid query parameters" });
      return;
    }
    const { status, page, limit } = parsed.data;

    const filter: Document = {};
    if (status) filter.status = status;

    const [data, total] = await Promise.all([
      collections
        .transactions()
        .aggregate([
          { $match: filter },
          { $sort: { createdAt: -1, _id: 1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: { from: "users", localField: "vendorId", foreignField: "_id", as: "vendor" },
          },
          { $unwind: { path: "$vendor", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              plan: 1,
              amount: 1,
              currency: 1,
              status: 1,
              createdAt: 1,
              vendor: {
                _id: "$vendor._id",
                name: "$vendor.name",
                email: "$vendor.email",
                businessName: "$vendor.businessName",
              },
            },
          },
        ])
        .toArray(),
      collections.transactions().countDocuments(filter),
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

export default router;