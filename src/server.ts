import app from "./app";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { cleanupDockerTestContainers } from "./services/docker-execution.service";

const HOST = "127.0.0.1";

async function startServer() {
  await cleanupDockerTestContainers();

  const server = app.listen(env.PORT, HOST, () => {
    console.log("--------------------------------");
    console.log("       CODEPILOT SERVER");
    console.log("--------------------------------");
    console.log(`Server: http://${HOST}:${env.PORT}`);
    console.log(`Health: http://${HOST}:${env.PORT}/api/v1/health`);
    console.log("Status: Running");
    console.log("--------------------------------");
  });

  server.on("error", (error) => {
    console.error("Server startup failed:", error);
    process.exitCode = 1;
  });

  let shuttingDown = false;

  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`\nReceived ${signal}. Shutting down CodePilot...`);

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });

        server.closeIdleConnections();
      });

      console.log("HTTP server closed.");

      await cleanupDockerTestContainers();
      console.log("Docker test containers cleaned up.");

      await prisma.$disconnect();
      console.log("Prisma disconnected.");
    } catch (error) {
      console.error("Shutdown cleanup failed:", error);
      process.exitCode = 1;
    }

    console.log("CodePilot shutdown finished.");
  }

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

startServer().catch((error) => {
  console.error("CodePilot startup failed:", error);
  process.exitCode = 1;
});
