import type { ErrorRequestHandler } from "express";
import { logger } from "../lib/logger";

export const errorMiddleware: ErrorRequestHandler = (
  error: unknown,
  req,
  res,
  next
) => {
  if (res.headersSent) {
    return next(error);
  }

  const requestId = res.getHeader("X-Request-ID");

  const err = error as {
    type?: string;
    status?: number;
    statusCode?: number;
  };

  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      error: "Invalid JSON request body.",
      requestId,
    });
  }

  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      error: "Request body is too large.",
      requestId,
    });
  }

  const statusCode = err?.statusCode ?? err?.status;

  if (
    typeof statusCode === "number" &&
    statusCode >= 400 &&
    statusCode < 500
  ) {
    return res.status(statusCode).json({
      success: false,
      error: "Invalid request.",
      requestId,
    });
  }

  logger.error(
    {
      event: "unhandled_api_error",
      requestId,
      method: req.method,
      path: req.path,
      err: error,
    },
    "Unhandled API error"
  );

  return res.status(500).json({
    success: false,
    error: "Internal server error.",
    requestId,
  });
};
