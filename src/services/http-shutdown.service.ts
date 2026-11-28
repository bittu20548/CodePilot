import type { Server } from "node:http";

export function closeHttpServer(
  server: Server,
  timeoutMs = 30_000
): Promise<void> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    return Promise.reject(
      new Error("HTTP shutdown timeout must be a positive integer")
    );
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (error) reject(error);
      else resolve();
    };

    const timer = setTimeout(() => {
      server.closeAllConnections();
      finish();
    }, timeoutMs);

    try {
      server.close((error) => {
        finish(error);
      });

      server.closeIdleConnections();
    } catch (error) {
      finish(
        error instanceof Error
          ? error
          : new Error("HTTP server shutdown failed")
      );
    }
  });
}
