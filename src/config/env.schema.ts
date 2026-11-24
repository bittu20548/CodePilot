import { z } from "zod";

export const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  HOST: z.string().min(1).default("127.0.0.1"),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  CODEPILOT_API_KEY: z.string().min(32),

  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),

  OLLAMA_MODEL: z.string().min(1).default("qwen2.5-coder:1.5b"),

  OLLAMA_EMBEDDING_MODEL: z.string().min(1).default("nomic-embed-text"),

  WORKSPACE_ROOT: z.string().min(1).default("./workspaces"),

  DATABASE_URL: z.string().url().refine(
    (value) =>
      value.startsWith("postgresql://") ||
      value.startsWith("postgres://"),
    "DATABASE_URL must be a PostgreSQL connection URL"
  ),
});
