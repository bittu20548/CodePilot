import express from "express";

import aiRoutes from "./routes/ai.routes";
import toolsRoutes from "./routes/tools.routes";
import agentRoutes from "./routes/agent.routes";
import repositoryRoutes from "./routes/repository.routes";
import { apiKeyMiddleware } from "./middleware/api-key.middleware";

const app = express();

app.use(express.json());

// Protect application API routes.
app.use("/api/v1/tools", apiKeyMiddleware, toolsRoutes);
app.use("/api/v1/agent", apiKeyMiddleware, agentRoutes);
app.use("/api/v1/repository", apiKeyMiddleware, repositoryRoutes);
app.use("/api/v1/ai", apiKeyMiddleware, aiRoutes);

// Public health check.
app.get("/api/v1/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "CodePilot API is running",
  });
});

export default app;
