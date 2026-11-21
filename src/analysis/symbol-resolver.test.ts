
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

// Importer
const importer = parseSource(
  "app.ts",
  `
  import { fetchUsers } from "./services";
  import { missingFunction } from "./user";
  `
);

// Barrel file
const services = parseSource(
  "services.ts",
  `
  export { getAllUsers as fetchUsers } from "./user";
  `
);

// Original implementation
const user = parseSource(
  "user.ts",
  `
  export function getAllUsers() {}
  `
);

const bindings = extractImportBindings(importer);

const exportsByFile = new Map([
  ["services.ts", extractExportSymbols(services)],
  ["user.ts", extractExportSymbols(user)],
]);

const results = resolveImportedSymbols({
  importer: "app.ts",
  bindings,
  fileSet: new Set([
    "app.ts",
    "services.ts",
    "user.ts",
  ]),
  exportsByFile,
});

console.log(
  JSON.stringify(results, null, 2)
);

const first = results[0];
const second = results[1];

const passed =
  first.status === "resolved" &&
  first.target === "services.ts" &&
  first.originalFile === "user.ts" &&
  first.originalName === "getAllUsers" &&
  second.status === "missing-export";

console.log(
  passed
    ? "\nRecursive resolution tests passed."
    : "\nRecursive resolution tests failed."
);

if (!passed) {
  process.exitCode = 1;
}
