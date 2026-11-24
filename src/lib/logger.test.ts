import test from "node:test";
import assert from "node:assert/strict";
import pino from "pino";

function captureLogger() {
  let output = "";

  const logger = pino(
    {
      level: "debug",
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: {
        paths: [
          "password",
          "token",
          "apiKey",
          "authorization",
          "headers.authorization",
          "headers.x-api-key",
          "DATABASE_URL",
          "CODEPILOT_API_KEY",
          "*.password",
          "*.token",
          "*.apiKey",
          "*.authorization",
        ],
        censor: "[REDACTED]",
      },
    },
    {
      write(chunk: string) {
        output += chunk;
      },
    }
  );

  return {
    logger,
    getOutput: () => output,
  };
}

test("writes structured JSON logs with timestamps and severity", () => {
  const { logger, getOutput } = captureLogger();

  logger.info({ event: "server_started" }, "CodePilot started");

  const entry = JSON.parse(getOutput());

  assert.equal(entry.level, 30);
  assert.equal(entry.event, "server_started");
  assert.equal(entry.msg, "CodePilot started");
  assert.equal(typeof entry.time, "string");
  assert.equal(Number.isNaN(Date.parse(entry.time)), false);
});

test("redacts common credential fields", () => {
  const { logger, getOutput } = captureLogger();

  logger.info({
    password: "secret-password",
    token: "secret-token",
    apiKey: "secret-api-key",
    authorization: "Bearer secret",
    headers: {
      authorization: "Bearer header-secret",
      "x-api-key": "header-secret-key",
    },
    DATABASE_URL: "postgresql://secret",
    CODEPILOT_API_KEY: "secret-codepilot-key",
  });

  const output = getOutput();

  for (const secret of [
    "secret-password",
    "secret-token",
    "secret-api-key",
    "Bearer secret",
    "Bearer header-secret",
    "header-secret-key",
    "postgresql://secret",
    "secret-codepilot-key",
  ]) {
    assert.equal(output.includes(secret), false, `Secret leaked: ${secret}`);
  }

  assert.equal((output.match(/\[REDACTED\]/g) || []).length >= 8, true);
});

test("supports debug logging", () => {
  const { logger, getOutput } = captureLogger();

  logger.debug({ event: "tool_execution" }, "Tool started");

  const entry = JSON.parse(getOutput());

  assert.equal(entry.level, 20);
  assert.equal(entry.event, "tool_execution");
});
