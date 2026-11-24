import app from "./app";
import { logger } from "./lib/logger";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { cleanupDockerTestContainers } from "./services/docker-execution.service";

const HOST = "127.0.0.1";

async function startServer() {
  await cleanupDockerTestContainers();

  const server = app.listen(env.PORT, HOST, () => {
    logger.info(
      {
        event: "server_started",
        host: HOST,
        port: env.PORT,
        healthUrl: `http://${HOST}:${env.PORT}/api/v1/health`,
      },
      "CodePilot server started"
    );
  });

  server.on("error", (error) => {
    logger.error({ event: "server_error", err: error }, "Server startup failed");
    process.exitCode = 1;
  });

  let shuttingDown = false;

  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info({ event: "shutdown_started", signal }, "CodePilot shutdown started");

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });

        server.closeIdleConnections();
      });

      logger.info({ event: "http_server_closed" }, "HTTP server closed");

      await cleanupDockerTestContainers();
      logger.info({ event: "docker_cleanup_completed" }, "Docker test containers cleaned up");

      await prisma.$disconnect();
      logger.info({ event: "prisma_disconnected" }, "Prisma disconnected");
    } catch (error) {
      logger.error({ event: "shutdown_cleanup_failed", err: error }, "Shutdown cleanup failed");
      process.exitCode = 1;
    }

    logger.info({ event: "shutdown_completed" }, "CodePilot shutdown finished");
  }

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

startServer().catch((error) => {
  logger.fatal({ event: "startup_failed", err: error }, "CodePilot startup failed");
  process.exitCode = 1;
});
