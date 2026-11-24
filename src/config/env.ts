
import "dotenv/config";

export const env = {
  PORT: Number(process.env.PORT ?? 3000),

  CODEPILOT_API_KEY: process.env.CODEPILOT_API_KEY ?? "",

  OLLAMA_BASE_URL:
    process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",

  OLLAMA_MODEL:
    process.env.OLLAMA_MODEL ?? "qwen2.5-coder:1.5b",

  OLLAMA_EMBEDDING_MODEL:
    process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text",

  WORKSPACE_ROOT:
    process.env.WORKSPACE_ROOT ?? "./workspaces",

  DATABASE_URL:
    process.env.DATABASE_URL ?? "",
};
