import { z } from "zod";

export const bookingBody = z.object({
  serviceId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid service ID"),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD"),
  eventLocation: z.string().trim().min(3).max(200),
  message: z.string().trim().max(1000).optional(),
});

export const bookingStatusBody = z.object({
  status: z.enum(["accepted", "rejected"]),
});