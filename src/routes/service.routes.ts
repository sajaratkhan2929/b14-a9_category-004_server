import { Router } from "express";
import { ObjectId, type Document } from "mongodb";
import { z } from "zod";
import { collections } from "../config/db.js";
import { SERVICE_CATEGORIES } from "../types/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { escapeRegex } from "../utils/escapeRegex.js";

const router = Router();

const listQuery = z.object({
  search: z.string().trim().optional(),
  category: z.enum(SERVICE_CATEGORIES).optional(),
  location: z.string().trim().optional(),
  sort: z.enum(["newest", "price_asc", "price_desc"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

// Joins vendor info from the users collection and keeps only safe fields.
const vendorStages: Document[] = [
  {
    $lookup: {
      from: "users",
      localField: "vendorId",
      foreignField: "_id",
      as: "vendor",
    },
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
      createdAt: 1,
      vendor: {
        _id: "$vendor._id",
        name: "$vendor.name",
        businessName: "$vendor.businessName",
        image: "$vendor.image",
        subscriptionPlan: "$vendor.subscriptionPlan",
      },
    },
  },
];

// GET /api/services?search=&category=&location=&sort=&page=&limit=
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid query parameters" });
      return;
    }
    const { search, category, location, sort, page, limit } = parsed.data;

    const filter: Document = { status: "approved", isActive: true };
    if (search) filter.serviceName = { $regex: escapeRegex(search), $options: "i" };
    if (category) filter.category = category;
    if (location) filter.location = { $regex: escapeRegex(location), $options: "i" };

    const sortStage: Document =
      sort === "price_asc"
        ? { price: 1, _id: 1 }
        : sort === "price_desc"
          ? { price: -1, _id: 1 }
          : { createdAt: -1, _id: 1 };

    const [data, total] = await Promise.all([
      collections
        .services()
        .aggregate([
          { $match: filter },
          { $sort: sortStage },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          ...vendorStages,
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

// GET /api/services/locations  (for the location filter dropdown)
// Uses aggregate because the MongoDB connection runs with apiStrict, which blocks distinct.
router.get(
  "/locations",
  asyncHandler(async (_req, res) => {
    const rows = await collections
      .services()
      .aggregate<{ _id: string }>([
        { $match: { status: "approved", isActive: true } },
        { $group: { _id: "$location" } },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    res.json({ success: true, data: rows.map((row) => row._id) });
  }),
);

// GET /api/services/:id
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid service ID" });
      return;
    }

    const [service] = await collections
      .services()
      .aggregate([
        { $match: { _id: new ObjectId(id), status: "approved", isActive: true } },
        ...vendorStages,
      ])
      .toArray();

    if (!service) {
      res.status(404).json({ success: false, message: "Service not found or unavailable" });
      return;
    }
    res.json({ success: true, data: service });
  }),
);

export default router;