
import app from "./app";
import { env } from "./config/env";

const server = app.listen(env.PORT, () => {
  console.log("--------------------------------");
  console.log("       CODEPILOT SERVER");
  console.log("--------------------------------");
  console.log(`Server: http://localhost:${env.PORT}`);
  console.log(`Health: http://localhost:${env.PORT}/api/v1/health`);
  console.log("Status: Running");
  console.log("--------------------------------");
});

// Handle unexpected server errors
server.on("error", (error) => {
  console.error("Server startup failed:", error);
  process.exit(1);
});
