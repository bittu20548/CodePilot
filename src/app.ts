
import express from "express";
import cors from "cors";

import aiRoutes from "./routes/ai.routes";
import toolsRoutes from "./routes/tools.routes";
import agentRoutes from "./routes/agent.routes";
import repositoryRoutes from "./routes/repository.routes";

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// API routes
app.use("/api/v1/tools", toolsRoutes);
app.use("/api/v1/agent", agentRoutes);
app.use("/api/v1/repository", repositoryRoutes);
app.use("/api/v1/ai", aiRoutes);

// Health check
app.get("/api/v1/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "CodePilot API is running",
  });
});

export default app;
