
import { resolveRelativeModule } from "./module-resolver";

const files = new Set([
  "src/index.ts",
  "src/user.ts",
  "src/services/auth.ts",
  "src/helpers/index.ts",
]);

const tests = [
  {
    importer: "src/index.ts",
    specifier: "./user",
    expected: "src/user.ts",
  },
  {
    importer: "src/index.ts",
    specifier: "./services/auth",
    expected: "src/services/auth.ts",
  },
  {
    importer: "src/index.ts",
    specifier: "./helpers",
    expected: "src/helpers/index.ts",
  },
  {
    importer: "src/index.ts",
    specifier: "./missing",
    expected: null,
  },
  {
    importer: "src/index.ts",
    specifier: "express",
    expected: null,
  },
];

for (const test of tests) {
  const actual = resolveRelativeModule(
    test.importer,
    test.specifier,
    files
  );

  const passed = actual === test.expected;

  console.log(
    `${passed ? "PASS" : "FAIL"}: ${test.specifier}`,
    `Expected: ${test.expected}`,
    `Received: ${actual}`
  );

  if (!passed) {
    process.exitCode = 1;
  }
}
