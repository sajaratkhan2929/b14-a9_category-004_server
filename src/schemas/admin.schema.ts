import { z } from "zod";

export const blockBody = z.object({
  isBlocked: z.boolean(),
});

export const serviceStatusBody = z.object({
  status: z.enum(["approved", "rejected"]),
});