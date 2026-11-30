import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { verifyToken } from "./middleware/auth.js";
import serviceRoutes from "./routes/service.routes.js";
import vendorServiceRoutes from "./routes/vendorService.routes.js";
import bookingRoutes from "./routes/booking.routes.js";
import vendorBookingRoutes from "./routes/vendorBooking.routes.js";

const app = express();

app.use(cors({ origin: env.clientUrl, credentials: true }));
// Note: the Stripe webhook route must be registered BEFORE this line later,
// because it needs the raw body.
app.use(express.json());

app.get("/", (_req: Request, res: Response) => {
  res.json({ success: true, message: "WedPlan API is running" });
});
app.get("/api/me", verifyToken, (req: Request, res: Response) => {
  res.json({ success: true, user: req.user });
});

app.use("/api/services", serviceRoutes);
app.use("/api/vendor/services", vendorServiceRoutes);

app.use("/api/bookings", bookingRoutes);
app.use("/api/vendor/bookings", vendorBookingRoutes);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ success: false, message: "Internal server error" });
});

export default app;