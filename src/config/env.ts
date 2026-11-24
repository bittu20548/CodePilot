import "dotenv/config";
import { envSchema } from "./env.schema";
import { logger } from "../lib/logger";

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  logger.fatal({ event: "invalid_environment_configuration" }, "Invalid environment configuration");

  for (const issue of parsedEnv.error.issues) {
    logger.error({ event: "environment_validation_issue", field: issue.path.join("."), message: issue.message }, "Environment validation failed");
  }

  throw new Error(
    "CodePilot cannot start because environment configuration is invalid."
  );
}

export const env = parsedEnv.data;
