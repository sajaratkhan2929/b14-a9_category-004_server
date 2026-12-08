import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { verifyToken } from "./middleware/auth.js";
import serviceRoutes from "./routes/service.routes.js";
import vendorServiceRoutes from "./routes/vendorService.routes.js";
import bookingRoutes from "./routes/booking.routes.js";
import vendorBookingRoutes from "./routes/vendorBooking.routes.js";
import adminStatsRoutes from "./routes/adminStats.routes.js";
import adminUserRoutes from "./routes/adminUsers.routes.js";
import adminServiceRoutes from "./routes/adminServices.routes.js";
import adminTransactionRoutes from "./routes/adminTransactions.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import { stripeWebhookHandler } from "./routes/stripeWebhook.routes.js";
import "./types/express.js";

const app = express();

app.use(cors({ origin: env.clientUrl, credentials: true }));
// Note: the Stripe 
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), stripeWebhookHandler);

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

app.use("/api/admin/stats", adminStatsRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/admin/services", adminServiceRoutes);
app.use("/api/admin/transactions", adminTransactionRoutes);

app.use("/api/payments", paymentRoutes);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ success: false, message: "Internal server error" });
});

export default app;