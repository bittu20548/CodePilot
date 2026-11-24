import app from "./app";
import { env } from "./config/env";

const HOST = "127.0.0.1";

const server = app.listen(env.PORT, HOST, () => {
  console.log("--------------------------------");
  console.log("       CODEPILOT SERVER");
  console.log("--------------------------------");
  console.log(`Server: http://${HOST}:${env.PORT}`);
  console.log(`Health: http://${HOST}:${env.PORT}/api/v1/health`);
  console.log("Status: Running");
  console.log("--------------------------------");
});

// Handle unexpected server errors
server.on("error", (error) => {
  console.error("Server startup failed:", error);
  process.exit(1);
});
