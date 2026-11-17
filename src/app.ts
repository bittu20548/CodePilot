
import express from "express";
import cors from "cors";
import aiRoutes from "./routes/ai.routes";
import toolsRoutes from "./routes/tools.routes";

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use("/api/v1/tools", toolsRoutes);

// Health check
app.get("/api/v1/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "CodePilot API is running",
  });
});

// AI routes
app.use("/api/v1/ai", aiRoutes);

export default app;
