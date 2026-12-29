import { Router } from "express";
import { ObjectId, type Document } from "mongodb";
import { z } from "zod";
import { collections } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { bookingStatusBody } from "../schemas/booking.schema.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validationMessage } from "../utils/validationMessage.js";

const router = Router();

// Every route below needs a valid token AND the vendor role.
router.use(verifyToken, requireRole("vendor"));

const listQuery = z.object({
  status: z.enum(["pending", "accepted", "rejected", "cancelled"]).optional(),
});

// GET /api/vendor/bookings?status= - requests for my services
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid status filter" });
      return;
    }

    const match: Document = { vendorId: new ObjectId(req.user!.id) };
    if (parsed.data.status) match.status = parsed.data.status;

    const data = await collections
      .bookings()
      .aggregate([
        { $match: match },
        { $sort: { createdAt: -1 } },
        {
          $lookup: { from: "users", localField: "customerId", foreignField: "_id", as: "customer" },
        },
        { $unwind: { path: "$customer", preserveNullAndEmptyArrays: true } },
        {
          $lookup: { from: "services", localField: "serviceId", foreignField: "_id", as: "service" },
        },
        { $unwind: { path: "$service", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            eventDate: 1,
            eventLocation: 1,
            message: 1,
            status: 1,
            createdAt: 1,
            customer: {
              _id: "$customer._id",
              name: "$customer.name",
              email: "$customer.email",
              image: "$customer.image",
            },
            service: {
              _id: "$service._id",
              serviceName: "$service.serviceName",
              category: "$service.category",
              price: "$service.price",
              image: { $arrayElemAt: ["$service.images", 0] },
            },
          },
        },
      ])
      .toArray();
    res.json({ success: true, data });
  }),
);

// PATCH /api/vendor/bookings/:id/status - accept or reject a pending request
router.patch(
  "/:id/status",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid booking ID" });
      return;
    }

    const parsed = bookingStatusBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: validationMessage(parsed.error) });
      return;
    }

    const booking = await collections.bookings().findOne({ _id: new ObjectId(id) });
    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }
    if (!booking.vendorId.equals(new ObjectId(req.user!.id))) {
      res
        .status(403)
        .json({ success: false, message: "You can only manage requests for your own services" });
      return;
    }

    // The status filter makes this atomic: a request can only be processed once.
    const result = await collections
      .bookings()
      .updateOne(
        { _id: booking._id, vendorId: booking.vendorId, status: "pending" },
        {
          $set: { status: parsed.data.status },
          ...(parsed.data.status === "rejected" ? { $unset: { activeBookingKey: "" } } : {}),
        },
      );
    if (result.matchedCount === 0) {
      res.status(409).json({
        success: false,
        message: "This request has already been processed or was cancelled",
      });
      return;
    }
    res.json({ success: true, message: `Booking ${parsed.data.status}` });
  }),
);

export default router;