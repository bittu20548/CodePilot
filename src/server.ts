import app from "./app";
import { logger } from "./lib/logger";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { cleanupDockerTestContainers } from "./services/docker-execution.service";
import { closeHttpServer } from "./services/http-shutdown.service";

const HOST = env.HOST;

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

    const shutdownDeadline = setTimeout(() => {
      logger.fatal(
        { event: "shutdown_deadline_exceeded", timeoutMs: 60_000 },
        "CodePilot shutdown exceeded its overall deadline"
      );
      process.exit(1);
    }, 60_000);

    let shutdownFailed = false;

    try {
      await closeHttpServer(server, 30_000);
      logger.info({ event: "http_server_closed" }, "HTTP server closed");
    } catch (error) {
      shutdownFailed = true;
      logger.error({ event: "http_shutdown_failed", err: error }, "HTTP server shutdown failed");
    }

    try {
      await cleanupDockerTestContainers();
      logger.info({ event: "docker_cleanup_completed" }, "Docker test containers cleaned up");
    } catch (error) {
      shutdownFailed = true;
      logger.error({ event: "docker_cleanup_failed", err: error }, "Docker cleanup failed");
    }

    try {
      await prisma.$disconnect();
      logger.info({ event: "prisma_disconnected" }, "Prisma disconnected");
    } catch (error) {
      shutdownFailed = true;
      logger.error({ event: "prisma_disconnect_failed", err: error }, "Prisma disconnect failed");
    }

    if (shutdownFailed) {
      process.exitCode = 1;
    }

    clearTimeout(shutdownDeadline);

    logger.info(
      { event: "shutdown_completed", success: !shutdownFailed },
      "CodePilot shutdown finished"
    );
  }

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

startServer().catch((error) => {
  logger.fatal({ event: "startup_failed", err: error }, "CodePilot startup failed");
  process.exitCode = 1;
});
