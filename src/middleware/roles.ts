import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../types/index.js";

export function requireRole(...allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({ success: false, message: "You do not have permission to do this" });
      return;
    }
    next();
  };
}