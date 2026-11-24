import test from "node:test";
import assert from "node:assert/strict";
import { envSchema } from "./env.schema";

const validEnv = {
  CODEPILOT_API_KEY: "a".repeat(64),
  DATABASE_URL: "postgresql://user:password@localhost:5433/codepilot",
};

test("accepts valid environment configuration", () => {
  const result = envSchema.safeParse(validEnv);

  assert.equal(result.success, true);

  if (result.success) {
    assert.equal(result.data.PORT, 3000);
    assert.equal(result.data.HOST, "127.0.0.1");
    assert.equal(result.data.OLLAMA_MODEL, "qwen2.5-coder:1.5b");
  }
});

test("rejects an invalid port", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    PORT: "70000",
  });

  assert.equal(result.success, false);
});

test("rejects a missing API key", () => {
  const result = envSchema.safeParse({
    DATABASE_URL: validEnv.DATABASE_URL,
  });

  assert.equal(result.success, false);
});

test("rejects a short API key", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    CODEPILOT_API_KEY: "short",
  });

  assert.equal(result.success, false);
});

test("rejects an invalid Ollama URL", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    OLLAMA_BASE_URL: "not-a-url",
  });

  assert.equal(result.success, false);
});

test("rejects a non-PostgreSQL database URL", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    DATABASE_URL: "mysql://user:password@localhost/database",
  });

  assert.equal(result.success, false);
});

test("defaults LOG_LEVEL to info", () => {
  const result = envSchema.safeParse(validEnv);

  assert.equal(result.success, true);

  if (result.success) {
    assert.equal(result.data.LOG_LEVEL, "info");
  }
});

test("accepts a valid debug logging level", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    LOG_LEVEL: "debug",
  });

  assert.equal(result.success, true);

  if (result.success) {
    assert.equal(result.data.LOG_LEVEL, "debug");
  }
});

test("rejects an invalid logging level", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    LOG_LEVEL: "verbose",
  });

  assert.equal(result.success, false);
});


test("accepts a deployment host address", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    HOST: "0.0.0.0",
  });

  assert.equal(result.success, true);

  if (result.success) {
    assert.equal(result.data.HOST, "0.0.0.0");
  }
});

test("rejects an empty host", () => {
  const result = envSchema.safeParse({
    ...validEnv,
    HOST: "",
  });

  assert.equal(result.success, false);
});
