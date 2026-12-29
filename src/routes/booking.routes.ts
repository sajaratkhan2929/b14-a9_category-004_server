import { Router } from "express";
import { ObjectId, type Document } from "mongodb";
import { collections } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { bookingBody } from "../schemas/booking.schema.js";
import type { BookingDoc } from "../types/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validationMessage } from "../utils/validationMessage.js";

const router = Router();

// Every route below needs a valid token AND the customer role.
router.use(verifyToken, requireRole("customer"));

// Joins service and vendor info, exposing only safe fields.
const detailStages: Document[] = [
  {
    $lookup: { from: "services", localField: "serviceId", foreignField: "_id", as: "service" },
  },
  { $unwind: { path: "$service", preserveNullAndEmptyArrays: true } },
  {
    $lookup: { from: "users", localField: "vendorId", foreignField: "_id", as: "vendor" },
  },
  { $unwind: { path: "$vendor", preserveNullAndEmptyArrays: true } },
  {
    $project: {
      eventDate: 1,
      eventLocation: 1,
      message: 1,
      status: 1,
      createdAt: 1,
      service: {
        _id: "$service._id",
        serviceName: "$service.serviceName",
        category: "$service.category",
        price: "$service.price",
        location: "$service.location",
        image: { $arrayElemAt: ["$service.images", 0] },
      },
      vendor: {
        _id: "$vendor._id",
        name: "$vendor.name",
        businessName: "$vendor.businessName",
        image: "$vendor.image",
      },
    },
  },
];

// POST /api/bookings - submit a booking request
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = bookingBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: validationMessage(parsed.error) });
      return;
    }
    const { serviceId, eventLocation, message } = parsed.data;

    const eventDate = new Date(`${parsed.data.eventDate}T00:00:00.000Z`);
    if (
      Number.isNaN(eventDate.getTime()) ||
      eventDate.toISOString().slice(0, 10) !== parsed.data.eventDate
    ) {
      res.status(400).json({ success: false, message: "Invalid event date" });
      return;
    }
    if (eventDate.getTime() <= Date.now()) {
      res.status(400).json({ success: false, message: "Event date must be in the future" });
      return;
    }

    // Only approved and active services can be booked.
    const service = await collections
      .services()
      .findOne({ _id: new ObjectId(serviceId), status: "approved", isActive: true });
    if (!service) {
      res.status(404).json({ success: false, message: "Service not found or unavailable" });
      return;
    }

    const customerId = new ObjectId(req.user!.id);
    if (service.vendorId.equals(customerId)) {
      res.status(403).json({ success: false, message: "You cannot book your own service" });
      return;
    }

    const duplicate = await collections.bookings().findOne({
      serviceId: service._id,
      customerId,
      eventDate,
      status: { $in: ["pending", "accepted"] },
    });
    if (duplicate) {
      res.status(409).json({
        success: false,
        message: "You already have an active request for this service on that date",
      });
      return;
    }

    const activeBookingKey = [
      service._id!.toString(),
      customerId.toString(),
      eventDate.toISOString(),
    ].join(":");

    const doc: BookingDoc = {
      serviceId: service._id!,
      vendorId: service.vendorId, // taken from the service, never from the client
      customerId,
      eventDate,
      eventLocation,
      message,
      status: "pending",
      activeBookingKey,
      createdAt: new Date(),
    };

    try {
      const result = await collections.bookings().insertOne(doc);
      res.status(201).json({ success: true, data: { ...doc, _id: result.insertedId } });
    } catch (error) {
      // A concurrent request may win the unique-index race after our read check.
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === 11000
      ) {
        res.status(409).json({
          success: false,
          message: "You already have an active request for this service on that date",
        });
        return;
      }
      throw error;
    }
  }),
);

// GET /api/bookings - my bookings
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const data = await collections
      .bookings()
      .aggregate([
        { $match: { customerId: new ObjectId(req.user!.id) } },
        { $sort: { createdAt: -1 } },
        ...detailStages,
      ])
      .toArray();
    res.json({ success: true, data });
  }),
);

// GET /api/bookings/:id - booking details (own bookings only)
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid booking ID" });
      return;
    }
    const [booking] = await collections
      .bookings()
      .aggregate([
        { $match: { _id: new ObjectId(id), customerId: new ObjectId(req.user!.id) } },
        ...detailStages,
      ])
      .toArray();
    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }
    res.json({ success: true, data: booking });
  }),
);

// PATCH /api/bookings/:id/cancel - cancel a pending booking
router.patch(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid booking ID" });
      return;
    }

    const booking = await collections.bookings().findOne({ _id: new ObjectId(id) });
    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }
    if (!booking.customerId.equals(new ObjectId(req.user!.id))) {
      res.status(403).json({ success: false, message: "You can only cancel your own bookings" });
      return;
    }

    // The status filter makes this atomic: only a still-pending booking matches.
    const result = await collections
      .bookings()
      .updateOne(
        { _id: booking._id, customerId: booking.customerId, status: "pending" },
        { $set: { status: "cancelled" }, $unset: { activeBookingKey: "" } },
      );
    if (result.matchedCount === 0) {
      res
        .status(409)
        .json({ success: false, message: "Only pending bookings can be cancelled" });
      return;
    }
    res.json({ success: true, message: "Booking cancelled" });
  }),
);

export default router;