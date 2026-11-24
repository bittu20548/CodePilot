import pino from "pino";

const allowedLevels = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;

const configuredLevel = process.env.LOG_LEVEL;

const logLevel = allowedLevels.includes(
  configuredLevel as (typeof allowedLevels)[number]
)
  ? configuredLevel!
  : "info";

export const logger = pino({
  level: logLevel,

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

  formatters: {
    level(label) {
      return { level: label };
    },
  },
});
