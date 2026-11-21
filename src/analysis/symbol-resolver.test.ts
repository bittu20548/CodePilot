
import * as ts from "typescript";

import { extractImportBindings } from "./import-bindings";
import { extractExportSymbols } from "./export-symbols";
import { resolveImportedSymbols } from "./symbol-resolver";

function parseSource(
  fileName: string,
  source: string
): ts.SourceFile {
  return ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
}

function runTest(
  name: string,
  importerSource: string,
  files: Record<string, string>,
  expected: {
    status: string;
    originalFile?: string | null;
    originalName?: string | null;
  }
): boolean {
  const importer = parseSource(
    "app.ts",
    importerSource
  );

  const bindings = extractImportBindings(importer);

  const fileSet = new Set([
    "app.ts",
    ...Object.keys(files),
  ]);

  const exportsByFile = new Map(
    Object.entries(files).map(([file, source]) => [
      file,
      extractExportSymbols(parseSource(file, source)),
    ])
  );

  const results = resolveImportedSymbols({
    importer: "app.ts",
    bindings,
    fileSet,
    exportsByFile,
  });

  const result = results[0];

  const passed =
    result !== undefined &&
    result.status === expected.status &&
    (expected.originalFile === undefined ||
      result.originalFile === expected.originalFile) &&
    (expected.originalName === undefined ||
      result.originalName === expected.originalName);

  console.log(
    `${passed ? "PASS" : "FAIL"}: ${name}`
  );

  if (!passed) {
    console.log("Expected:", expected);
    console.log("Received:", result);
  }

  return passed;
}

const tests = [
  runTest(
    "Direct export",
    `import { getUsers } from "./user";`,
    {
      "user.ts": `
        export function getUsers() {}
      `,
    },
    {
      status: "resolved",
      originalFile: "user.ts",
      originalName: "getUsers",
    }
  ),

  runTest(
    "Multiple re-export levels",
    `import { fetchUsers } from "./services";`,
    {
      "services.ts": `
        export { getAllUsers as fetchUsers } from "./api";
      `,
      "api.ts": `
        export { getAllUsers } from "./user";
      `,
      "user.ts": `
        export function getAllUsers() {}
      `,
    },
    {
      status: "resolved",
      originalFile: "user.ts",
      originalName: "getAllUsers",
    }
  ),

  runTest(
    "Star re-export",
    `import { getUsers } from "./services";`,
    {
      "services.ts": `
        export * from "./user";
      `,
      "user.ts": `
        export function getUsers() {}
      `,
    },
    {
      status: "resolved",
      originalFile: "user.ts",
      originalName: "getUsers",
    }
  ),

  runTest(
    "Circular re-export",
    `import { getUsers } from "./a";`,
    {
      "a.ts": `
        export { getUsers } from "./b";
      `,
      "b.ts": `
        export { getUsers } from "./a";
      `,
    },
    {
      status: "missing-export",
    }
  ),

  runTest(
    "Missing export",
    `import { missingFunction } from "./user";`,
    {
      "user.ts": `
        export function getUsers() {}
      `,
    },
    {
      status: "missing-export",
    }
  ),

  runTest(
    "CommonJS destructured require",
    `const { getAllUsers } = require("./user");`,
    {
      "user.js": `
        function getAllUsers() {
          return [];
        }

        module.exports = { getAllUsers };
      `,
    },
    {
      status: "resolved",
      originalFile: "user.js",
      originalName: "getAllUsers",
    }
  ),

  runTest(
    "CommonJS missing export",
    `const { getUsers } = require("./user");`,
    {
      "user.js": `
        function getAllUsers() {
          return [];
        }

        module.exports = { getAllUsers };
      `,
    },
    {
      status: "missing-export",
    }
  ),
];

const passedCount = tests.filter(Boolean).length;

console.log(
  `\n${passedCount}/${tests.length} tests passed.`
);

if (passedCount !== tests.length) {
  process.exitCode = 1;
}
