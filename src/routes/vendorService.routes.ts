import { Router, type Request, type Response } from "express";
import { ObjectId, type Filter, type ClientSession } from "mongodb";
import type { ZodError } from "zod";
import { collections, withVendorServiceLock } from "../config/db.js";
import { verifyToken } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { availabilityBody, serviceBody } from "../schemas/service.schema.js";
import type { AuthUser, ServiceDoc, UserDoc } from "../types/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { FREE_SERVICE_LIMIT, isPremium } from "../utils/plan.js";

const router = Router();
router.use(verifyToken, requireRole("vendor"));

function validationMessage(error: ZodError): string {
  const issue = error.issues[0];
  const field = issue.path.join(".");
  return field ? `${field}: ${issue.message}` : issue.message;
}

function asAuthUser(user: UserDoc): AuthUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    subscriptionPlan: user.subscriptionPlan ?? "free",
    subscriptionExpiresAt: user.subscriptionExpiresAt,
  };
}

async function countActiveServices(
  vendorId: ObjectId,
  session: ClientSession,
  excludeId?: ObjectId,
): Promise<number> {
  const filter: Filter<ServiceDoc> = {
    vendorId,
    isActive: true,
    status: { $in: ["pending", "approved"] },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  return collections.services().countDocuments(filter, { session });
}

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

router.get("/", asyncHandler(async (req, res) => {
  const data = await collections.services()
    .find({ vendorId: new ObjectId(req.user!.id) })
    .sort({ createdAt: -1 })
    .toArray();
  res.json({ success: true, data });
}));

router.post("/", asyncHandler(async (req, res) => {
  const parsed = serviceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: validationMessage(parsed.error) });
    return;
  }

  const vendorId = new ObjectId(req.user!.id);
  const doc: ServiceDoc = {
    ...parsed.data,
    vendorId,
    status: "pending",
    isActive: true,
    createdAt: new Date(),
  };

  const created = await withVendorServiceLock(vendorId, async (session, vendor) => {
    if (!isPremium(asAuthUser(vendor))) {
      // Count every existing submission, including inactive and rejected ones.
      // The persisted counter also remembers posts that were later deleted.
      const existingPosts = await collections.services().countDocuments(
        { vendorId },
        { session },
      );
      const postsUsed = Math.max(vendor.servicePostCount ?? 0, existingPosts);
      if (postsUsed >= FREE_SERVICE_LIMIT) return null;

      await collections.users().updateOne(
        { _id: vendorId, role: "vendor" },
        { $set: { servicePostCount: postsUsed + 1 } },
        { session },
      );
    }
    const result = await collections.services().insertOne(doc, { session });
    return { ...doc, _id: result.insertedId };
  });

  if (!created) {
    res.status(403).json({ success: false, code: "PLAN_LIMIT", message: planLimitMessage });
    return;
  }
  res.status(201).json({ success: true, data: created });
}));

router.put("/:id", asyncHandler(async (req, res) => {
  const service = await loadOwnedService(req, res);
  if (!service) return;

  const parsed = serviceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: validationMessage(parsed.error) });
    return;
  }

  const updated = await withVendorServiceLock(service.vendorId, async (session, vendor) => {
    const current = await collections.services().findOne(
      { _id: service._id, vendorId: service.vendorId },
      { session },
    );
    if (!current) return null;

    await collections.services().updateOne(
      { _id: service._id, vendorId: service.vendorId },
      { $set: { ...parsed.data, status: "pending" } },
      { session },
    );
    return collections.services().findOne({ _id: service._id }, { session });
  });

  if (!updated) {
    res.status(403).json({ success: false, code: "PLAN_LIMIT", message: planLimitMessage });
    return;
  }
  res.json({ success: true, data: updated });
}));

router.patch("/:id/availability", asyncHandler(async (req, res) => {
  const service = await loadOwnedService(req, res);
  if (!service) return;

  const parsed = availabilityBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: validationMessage(parsed.error) });
    return;
  }

  const { isActive } = parsed.data;
  const allowed = await withVendorServiceLock(service.vendorId, async (session, vendor) => {
    const current = await collections.services().findOne(
      { _id: service._id, vendorId: service.vendorId },
      { session },
    );
    if (!current) return false;

    await collections.services().updateOne(
      { _id: service._id, vendorId: service.vendorId },
      { $set: { isActive } },
      { session },
    );
    return true;
  });

  if (!allowed) {
    res.status(403).json({ success: false, code: "PLAN_LIMIT", message: planLimitMessage });
    return;
  }
  res.json({ success: true, message: isActive ? "Service activated" : "Service deactivated" });
}));

router.delete("/:id", asyncHandler(async (req, res) => {
  const service = await loadOwnedService(req, res);
  if (!service) return;

  const deleted = await withVendorServiceLock(service.vendorId, async (session) => {
    const openBookings = await collections.bookings().countDocuments({
      serviceId: service._id,
      status: { $in: ["pending", "accepted"] },
    }, { session });
    if (openBookings > 0) return false;

    await collections.services().deleteOne(
      { _id: service._id, vendorId: service.vendorId },
      { session },
    );
    return true;
  });

  if (!deleted) {
    res.status(409).json({
      success: false,
      message: "This service has pending or accepted bookings and cannot be deleted",
    });
    return;
  }
  res.json({ success: true, message: "Service deleted" });
}));

export default router;
