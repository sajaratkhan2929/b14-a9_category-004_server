import { Router, type Request, type Response } from "express";
import { ObjectId, type Filter } from "mongodb";
import type { ZodError } from "zod";
import { collections } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { availabilityBody, serviceBody } from "../schemas/service.schema.js";
import type { ServiceDoc } from "../types/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { FREE_SERVICE_LIMIT, isPremium } from "../utils/plan.js";

const router = Router();

// Every route below needs a valid token AND the vendor role.
router.use(verifyToken, requireRole("vendor"));

function validationMessage(error: ZodError): string {
  const issue = error.issues[0];
  const field = issue.path.join(".");
  return field ? `${field}: ${issue.message}` : issue.message;
}

async function countActiveServices(vendorId: ObjectId, excludeId?: ObjectId): Promise<number> {
  const filter: Filter<ServiceDoc> = {
    vendorId,
    isActive: true,
    status: { $in: ["pending", "approved"] },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  return collections.services().countDocuments(filter);
}

// Loads a service and makes sure it belongs to the logged-in vendor.
async function loadOwnedService(req: Request, res: Response): Promise<ServiceDoc | null> {
  const id = String(req.params.id);
  if (!ObjectId.isValid(id)) {
    res.status(400).json({ success: false, message: "Invalid service ID" });
    return null;
  }
  const service = await collections.services().findOne({ _id: new ObjectId(id) });
  if (!service) {
    res.status(404).json({ success: false, message: "Service not found" });
    return null;
  }
  if (!service.vendorId.equals(new ObjectId(req.user!.id))) {
    res.status(403).json({ success: false, message: "You can only manage your own services" });
    return null;
  }
  return service;
}

const planLimitMessage = `Free plan allows up to ${FREE_SERVICE_LIMIT} active services. Upgrade to Premium for unlimited services.`;

// GET /api/vendor/services - all services of the logged-in vendor
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const data = await collections
      .services()
      .find({ vendorId: new ObjectId(req.user!.id) })
      .sort({ createdAt: -1 })
      .toArray();
    res.json({ success: true, data });
  }),
);

// POST /api/vendor/services - create a service (starts as pending)
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = serviceBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: validationMessage(parsed.error) });
      return;
    }

    const vendorId = new ObjectId(req.user!.id);
    if (!isPremium(req.user!) && (await countActiveServices(vendorId)) >= FREE_SERVICE_LIMIT) {
      res.status(403).json({ success: false, code: "PLAN_LIMIT", message: planLimitMessage });
      return;
    }

    const doc: ServiceDoc = {
      ...parsed.data,
      vendorId,
      status: "pending",
      isActive: true,
      createdAt: new Date(),
    };
    const result = await collections.services().insertOne(doc);
    res.status(201).json({ success: true, data: { ...doc, _id: result.insertedId } });
  }),
);

// PUT /api/vendor/services/:id - update own service (goes back to pending review)
router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const service = await loadOwnedService(req, res);
    if (!service) return;

    const parsed = serviceBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: validationMessage(parsed.error) });
      return;
    }

    await collections
      .services()
      .updateOne(
        { _id: service._id, vendorId: service.vendorId },
        { $set: { ...parsed.data, status: "pending" } },
      );
    const updated = await collections.services().findOne({ _id: service._id });
    res.json({ success: true, data: updated });
  }),
);

// PATCH /api/vendor/services/:id/availability - turn a service on or off
router.patch(
  "/:id/availability",
  asyncHandler(async (req, res) => {
    const service = await loadOwnedService(req, res);
    if (!service) return;

    const parsed = availabilityBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: validationMessage(parsed.error) });
      return;
    }

    const { isActive } = parsed.data;
    if (isActive && !service.isActive && !isPremium(req.user!)) {
      const active = await countActiveServices(service.vendorId, service._id);
      if (active >= FREE_SERVICE_LIMIT) {
        res.status(403).json({ success: false, code: "PLAN_LIMIT", message: planLimitMessage });
        return;
      }
    }

    await collections
      .services()
      .updateOne({ _id: service._id, vendorId: service.vendorId }, { $set: { isActive } });
    res.json({ success: true, message: isActive ? "Service activated" : "Service deactivated" });
  }),
);

// DELETE /api/vendor/services/:id
router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const service = await loadOwnedService(req, res);
    if (!service) return;

    const openBookings = await collections.bookings().countDocuments({
      serviceId: service._id,
      status: { $in: ["pending", "accepted"] },
    });
    if (openBookings > 0) {
      res.status(409).json({
        success: false,
        message: "This service has pending or accepted bookings and cannot be deleted",
      });
      return;
    }

    await collections.services().deleteOne({ _id: service._id, vendorId: service.vendorId });
    res.json({ success: true, message: "Service deleted" });
  }),
);

export default router;