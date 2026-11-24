import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import app from "../app";
import { errorMiddleware } from "./error.middleware";

async function withServer(
  callback: (baseUrl: string) => Promise<void>
) {
  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server address");
  }

  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await callback(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

test("returns 400 for malformed JSON", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/agent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: "{invalid-json",
    });

    const body = await response.json() as {
      success: boolean;
      error: string;
      requestId: string;
    };

    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error, "Invalid JSON request body.");
    assert.ok(body.requestId);
    assert.equal(response.headers.get("x-request-id"), body.requestId);
  });
});

test("returns 413 for oversized JSON", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/agent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: "x".repeat(1_100_000),
      }),
    });

    const body = await response.json() as {
      success: boolean;
      error: string;
      requestId: string;
    };

    assert.equal(response.status, 413);
    assert.equal(body.success, false);
    assert.equal(body.error, "Request body is too large.");
    assert.ok(body.requestId);
    assert.equal(response.headers.get("x-request-id"), body.requestId);
  });
});

test("returns a safe 500 response for unexpected errors", async () => {
  const express = (await import("express")).default;

  const testApp = express();

  testApp.use((_req, _res, next) => {
    next(new Error("sensitive internal database failure"));
  });

  testApp.use(errorMiddleware);

  const server = http.createServer(testApp);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server address");
  }

  try {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/test`
    );

    const body = await response.json() as {
      success: boolean;
      error: string;
    };

    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.error, "Internal server error.");
    assert.equal(
      JSON.stringify(body).includes("sensitive internal database failure"),
      false
    );
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
});

test("preserves valid client error status codes", async () => {
  const express = (await import("express")).default;

  const testApp = express();

  testApp.use((_req, _res, next) => {
    const error = Object.assign(
      new Error("Unsupported media type"),
      { status: 415 }
    );

    next(error);
  });

  testApp.use(errorMiddleware);

  const server = http.createServer(testApp);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server address");
  }

  try {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/test`
    );

    const body = await response.json() as {
      success: boolean;
      error: string;
    };

    assert.equal(response.status, 415);
    assert.equal(body.success, false);
    assert.equal(body.error, "Invalid request.");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
});

test("returns a consistent JSON 404 for unknown endpoints", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/unknown-endpoint`);

    const body = await response.json() as {
      success: boolean;
      error: string;
      requestId: string;
    };

    assert.equal(response.status, 404);
    assert.equal(body.success, false);
    assert.equal(body.error, "API endpoint not found.");
    assert.ok(body.requestId);
    assert.equal(response.headers.get("x-request-id"), body.requestId);
  });
});
