
import express from "express";
import cors from "cors";
import aiRoutes from "./routes/ai.routes";

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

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
