import { timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { env } from "../config/env";

export function apiKeyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const expectedKey = env.CODEPILOT_API_KEY;
  const providedKey = req.get("x-api-key");

  if (!expectedKey) {
    return res.status(503).json({
      success: false,
      error: "API authentication is not configured.",
    });
  }

  if (!providedKey) {
    return res.status(401).json({
      success: false,
      error: "API key required.",
    });
  }

  const expectedBuffer = Buffer.from(expectedKey, "utf-8");
  const providedBuffer = Buffer.from(providedKey, "utf-8");

  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    return res.status(401).json({
      success: false,
      error: "Invalid API key.",
    });
  }

  next();
}
