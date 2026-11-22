
import type {
  SymbolDependencyGraph,
} from "./symbol-dependency-graph";

import {
  analyzeSymbolImpact,
} from "./symbol-impact-analyzer";

function createGraph(
  edges: Array<{
    fromFile: string;
    fromName: string;
    toFile: string;
    toName: string;
  }>
): SymbolDependencyGraph {
  const nodes = new Map<
    string,
    { id: string; file: string; name: string }
  >();

  const graphEdges: SymbolDependencyGraph["edges"] = [];

  function createId(file: string, name: string): string {
    return JSON.stringify([file, name]);
  }

  for (const edge of edges) {
    const from = createId(edge.fromFile, edge.fromName);
    const to = createId(edge.toFile, edge.toName);

    nodes.set(from, {
      id: from,
      file: edge.fromFile,
      name: edge.fromName,
    });

    nodes.set(to, {
      id: to,
      file: edge.toFile,
      name: edge.toName,
    });

    graphEdges.push({
      from,
      to,
      importer: edge.fromFile,
      target: edge.toFile,
      localName: edge.fromName,
      importedName: edge.toName,
    });
  }

  return {
    summary: {
      totalNodes: nodes.size,
      totalEdges: graphEdges.length,
      resolvedImports: graphEdges.length,
      unresolvedImports: 0,
    },
    nodes: Array.from(nodes.values()),
    edges: graphEdges,
    unresolved: [],
  };
}

function runTest(
  name: string,
  passed: boolean
): boolean {
  console.log(`${passed ? "PASS" : "FAIL"}: ${name}`);
  return passed;
}

const tests = [
  runTest(
    "Direct dependent",
    (() => {
      const graph = createGraph([
        {
          fromFile: "service.ts",
          fromName: "authenticate",
          toFile: "auth.ts",
          toName: "verifyPassword",
        },
      ]);

      const result = analyzeSymbolImpact(
        graph,
        "auth.ts",
        "verifyPassword"
      );

      return (
        result.summary.targetFound &&
        result.summary.totalAffectedSymbols === 1 &&
        result.affectedSymbols[0]?.name === "authenticate" &&
        result.affectedSymbols[0]?.depth === 1
      );
    })()
  ),

  runTest(
    "Indirect dependent",
    (() => {
      const graph = createGraph([
        {
          fromFile: "service.ts",
          fromName: "authenticate",
          toFile: "auth.ts",
          toName: "verifyPassword",
        },
        {
          fromFile: "controller.ts",
          fromName: "login",
          toFile: "service.ts",
          toName: "authenticate",
        },
      ]);

      const result = analyzeSymbolImpact(
        graph,
        "auth.ts",
        "verifyPassword"
      );

      return (
        result.summary.totalAffectedSymbols === 2 &&
        result.affectedSymbols[0]?.depth === 1 &&
        result.affectedSymbols[1]?.depth === 2
      );
    })()
  ),

  runTest(
    "Circular dependencies do not cause infinite traversal",
    (() => {
      const graph = createGraph([
        {
          fromFile: "a.ts",
          fromName: "functionA",
          toFile: "b.ts",
          toName: "functionB",
        },
        {
          fromFile: "b.ts",
          fromName: "functionB",
          toFile: "a.ts",
          toName: "functionA",
        },
      ]);

      const result = analyzeSymbolImpact(
        graph,
        "b.ts",
        "functionB"
      );

      return (
        result.summary.totalAffectedSymbols === 1 &&
        result.affectedSymbols[0]?.name === "functionA"
      );
    })()
  ),

  runTest(
    "Symbol with no dependents",
    (() => {
      const graph = createGraph([]);

      // Add a standalone symbol to the graph.
      const id = JSON.stringify(["auth.ts", "verifyPassword"]);

      graph.nodes.push({
        id,
        file: "auth.ts",
        name: "verifyPassword",
      });

      graph.summary.totalNodes = 1;

      const result = analyzeSymbolImpact(
        graph,
        "auth.ts",
        "verifyPassword"
      );

      return (
        result.summary.targetFound &&
        result.summary.totalAffectedSymbols === 0 &&
        result.summary.totalAffectedFiles === 0
      );
    })()
  ),

  runTest(
    "Missing target symbol",
    (() => {
      const graph = createGraph([]);

      const result = analyzeSymbolImpact(
        graph,
        "missing.ts",
        "unknownFunction"
      );

      return (
        !result.summary.targetFound &&
        result.summary.totalAffectedSymbols === 0
      );
    })()
  ),
];

const passedCount = tests.filter(Boolean).length;

console.log(`\n${passedCount}/${tests.length} tests passed.`);

if (passedCount !== tests.length) {
  process.exitCode = 1;
}
