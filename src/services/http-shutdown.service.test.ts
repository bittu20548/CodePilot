import test from "node:test";
import assert from "node:assert/strict";
import { createServer, get } from "node:http";
import { closeHttpServer } from "./http-shutdown.service";

test("waits for active HTTP requests during graceful shutdown", async () => {
  let markRequestReceived!: () => void;

  const requestReceived = new Promise<void>((resolve) => {
    markRequestReceived = resolve;
  });

  const server = createServer((_request, response) => {
    markRequestReceived();

    setTimeout(() => {
      response.end("completed");
    }, 100);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const responsePromise = new Promise<string>((resolve, reject) => {
    get(
      {
        hostname: "127.0.0.1",
        port: address.port,
        path: "/",
        headers: { connection: "close" },
      },
      (response) => {
        let body = "";

      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => resolve(body));
      response.on("error", reject);
    }).on("error", reject);
  });

  await requestReceived;

  const shutdownPromise = closeHttpServer(server, 1_000);

  assert.equal(await responsePromise, "completed");
  await shutdownPromise;
  assert.equal(server.listening, false);
});

test("force-closes active HTTP connections after the shutdown deadline", async () => {
  const server = createServer((_request, _response) => {
    // Intentionally leave this request open.
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const request = get(`http://127.0.0.1:${address.port}`);
  request.on("error", () => {
    // Expected when the shutdown deadline force-closes the connection.
  });

  await new Promise<void>((resolve) => {
    request.once("socket", resolve);
  });

  await closeHttpServer(server, 100);

  assert.equal(server.listening, false);
});

test("rejects invalid HTTP shutdown timeout values", async () => {
  const server = createServer();

  await assert.rejects(
    closeHttpServer(server, 0),
    /HTTP shutdown timeout must be a positive integer/
  );

  await assert.rejects(
    closeHttpServer(server, 1.5),
    /HTTP shutdown timeout must be a positive integer/
  );
});
