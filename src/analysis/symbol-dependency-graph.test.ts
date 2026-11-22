import type { SymbolResolution } from "./symbol-resolver";

import { buildSymbolDependencyGraph } from "./symbol-dependency-graph";

function runTest(
  name: string,
  resolutions: SymbolResolution[],
  expected: {
    totalNodes: number;
    totalEdges: number;
    unresolvedImports: number;
  }
): boolean {
  const graph = buildSymbolDependencyGraph(resolutions);

  const passed =
    graph.summary.totalNodes === expected.totalNodes &&
    graph.summary.totalEdges === expected.totalEdges &&
    graph.summary.unresolvedImports ===
      expected.unresolvedImports;

  console.log(`${passed ? "PASS" : "FAIL"}: ${name}`);

  if (!passed) {
    console.log("Expected:", expected);
    console.log("Received:", graph.summary);
  }

  return passed;
}

const tests = [
  runTest(
    "Direct symbol dependency",
    [
      {
        importer: "index.ts",
        target: "user.ts",
        importedName: "getUsers",
        localName: "getUsers",
        status: "resolved",
        exportKind: "declaration",
        isTypeOnly: false,
        originalFile: "user.ts",
        originalName: "getUsers",
        resolutionChain: ["user.ts:getUsers"],
      },
    ],
    {
      totalNodes: 2,
      totalEdges: 1,
      unresolvedImports: 0,
    }
  ),

  runTest(
    "Missing export is recorded",
    [
      {
        importer: "index.ts",
        target: "user.ts",
        importedName: "getUsers",
        localName: "getUsers",
        status: "missing-export",
        exportKind: null,
        isTypeOnly: false,
        originalFile: null,
        originalName: null,
        resolutionChain: ["user.ts:getUsers"],
      },
    ],
    {
      totalNodes: 0,
      totalEdges: 0,
      unresolvedImports: 1,
    }
  ),

  runTest(
    "Multiple importers depend on one symbol",
    [
      {
        importer: "index.ts",
        target: "user.ts",
        importedName: "getUsers",
        localName: "getUsers",
        status: "resolved",
        exportKind: "declaration",
        isTypeOnly: false,
        originalFile: "user.ts",
        originalName: "getUsers",
        resolutionChain: ["user.ts:getUsers"],
      },
      {
        importer: "admin.ts",
        target: "user.ts",
        importedName: "getUsers",
        localName: "fetchUsers",
        status: "resolved",
        exportKind: "declaration",
        isTypeOnly: false,
        originalFile: "user.ts",
        originalName: "getUsers",
        resolutionChain: ["user.ts:getUsers"],
      },
    ],
    {
      totalNodes: 3,
      totalEdges: 2,
      unresolvedImports: 0,
    }
  ),
];

const passedCount = tests.filter(Boolean).length;

console.log(`\n${passedCount}/${tests.length} tests passed.`);

if (passedCount !== tests.length) {
  process.exitCode = 1;
}
