import type { RequestHandler } from "express";

export const notFoundMiddleware: RequestHandler = (req, res) => {
  res.status(404).json({
    success: false,
    error: "API endpoint not found.",
    requestId: res.getHeader("X-Request-ID"),
  });
};
