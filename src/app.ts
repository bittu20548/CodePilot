import express from "express";
import { randomUUID } from "node:crypto";

import aiRoutes from "./routes/ai.routes";
import toolsRoutes from "./routes/tools.routes";
import agentRoutes from "./routes/agent.routes";
import repositoryRoutes from "./routes/repository.routes";
import { apiKeyMiddleware } from "./middleware/api-key.middleware";
import { apiRateLimiter } from "./middleware/rate-limit.middleware";
import { logger } from "./lib/logger";
import { errorMiddleware } from "./middleware/error.middleware";
import { notFoundMiddleware } from "./middleware/not-found.middleware";

const app = express();

app.use((req, res, next) => {
  const requestId = randomUUID();
  const startedAt = process.hrtime.bigint();

  res.setHeader("X-Request-ID", requestId);

  res.on("finish", () => {
    const durationMs =
      Number(process.hrtime.bigint() - startedAt) / 1_000_000;

    logger.info(
      {
        event: "http_request",
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      },
      "HTTP request completed"
    );
  });

  next();
});

app.use(express.json({ limit: "1mb" }));

// Protect application API routes.
app.use("/api/v1/tools", apiKeyMiddleware, apiRateLimiter, toolsRoutes);
app.use("/api/v1/agent", apiKeyMiddleware, apiRateLimiter, agentRoutes);
app.use("/api/v1/repository", apiKeyMiddleware, apiRateLimiter, repositoryRoutes);
app.use("/api/v1/ai", apiKeyMiddleware, apiRateLimiter, aiRoutes);

// Public health check.
app.get("/api/v1/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "CodePilot API is running",
  });
});

// Return consistent JSON for unknown endpoints.
app.use(notFoundMiddleware);

// Centralized error handling must be registered after all routes.
app.use(errorMiddleware);

export default app;
