import "dotenv/config";
import { envSchema } from "./env.schema";

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error("Invalid environment configuration:");

  for (const issue of parsedEnv.error.issues) {
    console.error(`- ${issue.path.join(".")}: ${issue.message}`);
  }

  throw new Error(
    "CodePilot cannot start because environment configuration is invalid."
  );
}

export const env = parsedEnv.data;
