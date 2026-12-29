import { Router } from "express";
import { ObjectId, type Document } from "mongodb";
import { z } from "zod";
import { collections, withVendorServiceLock } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { serviceStatusBody } from "../schemas/admin.schema.js";
import { SERVICE_CATEGORIES } from "../types/index.js";
import { FREE_SERVICE_LIMIT, isPremium } from "../utils/plan.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { validationMessage } from "../utils/validationMessage.js";

const router = Router();

router.use(verifyToken, requireRole("admin"));

const listQuery = z.object({
  search: z.string().trim().optional(),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  category: z.enum(SERVICE_CATEGORIES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

// GET /api/admin/services?search=&status=&category=&page=&limit=
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid query parameters" });
      return;
    }
    const { search, status, category, page, limit } = parsed.data;

    const filter: Document = {};
    if (status) filter.status = status;
    if (category) filter.category = category;
    if (search) filter.serviceName = { $regex: escapeRegex(search), $options: "i" };

    const [data, total] = await Promise.all([
      collections
        .services()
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
              serviceName: 1,
              category: 1,
              description: 1,
              price: 1,
              location: 1,
              images: 1,
              status: 1,
              isActive: 1,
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
      collections.services().countDocuments(filter),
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

// PATCH /api/admin/services/:id/status - approve or reject (also for published services)
router.patch(
  "/:id/status",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid service ID" });
      return;
    }

    const parsed = serviceStatusBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: validationMessage(parsed.error) });
      return;
    }

    const serviceId = new ObjectId(id);
    const existing = await collections.services().findOne({ _id: serviceId });
    if (!existing) {
      res.status(404).json({ success: false, message: "Service not found" });
      return;
    }

    const updated = await withVendorServiceLock(existing.vendorId, async (session, vendor) => {
      const current = await collections.services().findOne({ _id: serviceId }, { session });
      if (!current) return true;

      const becomesCounted = current.isActive &&
        !["pending", "approved"].includes(current.status) &&
        ["pending", "approved"].includes(parsed.data.status);
      const premium = isPremium({
        id: vendor._id.toString(),
        name: vendor.name,
        email: vendor.email,
        role: vendor.role,
        subscriptionPlan: vendor.subscriptionPlan ?? "free",
        subscriptionExpiresAt: vendor.subscriptionExpiresAt,
      });

      if (becomesCounted && !premium) {
        const activeCount = await collections.services().countDocuments({
          vendorId: current.vendorId,
          isActive: true,
          status: { $in: ["pending", "approved"] },
          _id: { $ne: serviceId },
        }, { session });
        if (activeCount >= FREE_SERVICE_LIMIT) return false;
      }

      await collections.services().updateOne(
        { _id: serviceId },
        { $set: { status: parsed.data.status } },
        { session },
      );
      return true;
    });

    if (!updated) {
      res.status(403).json({
        success: false,
        code: "PLAN_LIMIT",
        message: `This vendor's Free plan allows up to ${FREE_SERVICE_LIMIT} active services. The service cannot be approved until the vendor frees a slot or upgrades.`,
      });
      return;
    }
    res.json({ success: true, message: `Service ${parsed.data.status}` });
  }),
);

// DELETE /api/admin/services/:id - remove an inappropriate service
router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid service ID" });
      return;
    }

    const service = await collections.services().findOne({ _id: new ObjectId(id) });
    if (!service) {
      res.status(404).json({ success: false, message: "Service not found" });
      return;
    }

    // Customers must not be left with an open booking for a deleted service.
    await collections
      .bookings()
      .updateMany(
        { serviceId: service._id, status: { $in: ["pending", "accepted"] } },
        { $set: { status: "cancelled" }, $unset: { activeBookingKey: "" } },
      );
    await collections.services().deleteOne({ _id: service._id });
    res.json({ success: true, message: "Service deleted" });
  }),
);

export default router;