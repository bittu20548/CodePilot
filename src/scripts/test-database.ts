
import { prisma } from "../lib/prisma";

async function main() {
  try {
    const result = await prisma.$queryRaw`
      SELECT
        current_database() AS database,
        current_timestamp AS connected_at
    `;

    console.log("================================");
    console.log("  CODEPILOT DATABASE TEST");
    console.log("================================");
    console.log("Connection successful!");
    console.log("Database result:", result);
  } catch (error) {
    console.error("Database connection failed:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
