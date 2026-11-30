import { Router } from "express";
import { collections } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

router.use(verifyToken, requireRole("admin"));

// GET /api/admin/stats
router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const [
      totalUsers,
      totalVendors,
      totalCustomers,
      totalServices,
      pendingServices,
      totalTransactions,
    ] = await Promise.all([
      collections.users().countDocuments(),
      collections.users().countDocuments({ role: "vendor" }),
      collections.users().countDocuments({ role: "customer" }),
      collections.services().countDocuments(),
      collections.services().countDocuments({ status: "pending" }),
      collections.transactions().countDocuments(),
    ]);

    res.json({
      success: true,
      data: {
        totalUsers,
        totalVendors,
        totalCustomers,
        totalServices,
        pendingServices,
        totalTransactions,
      },
    });
  }),
);

export default router;