import { z } from "zod";
import { SERVICE_CATEGORIES } from "../types/index.js";

// Only accept images hosted on ImgBB.
const imgbbUrl = z
  .string()
  .url()
  .refine(
    (value) => {
      const url = new URL(value);
      return url.protocol === "https:" && /(^|\.)ibb\.co(\.com)?$/.test(url.hostname);
    },
    { message: "Images must be hosted on ImgBB" },
  );

export const serviceBody = z.object({
  serviceName: z.string().trim().min(3).max(100),
  category: z.enum(SERVICE_CATEGORIES),
  description: z.string().trim().min(20).max(2000),
  price: z.coerce.number().positive().max(100_000_000),
  location: z.string().trim().min(2).max(100),
  images: z.array(imgbbUrl).min(1).max(5),
});

export const availabilityBody = z.object({
  isActive: z.boolean(),
});