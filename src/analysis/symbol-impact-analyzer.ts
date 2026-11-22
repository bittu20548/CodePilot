
import type {
  SymbolDependencyGraph,
} from "./symbol-dependency-graph";

export interface AffectedSymbol {
  id: string;
  file: string;
  name: string;
  depth: number;
}

export interface SymbolImpactResult {
  target: {
    id: string;
    file: string;
    name: string;
  };
  summary: {
    targetFound: boolean;
    totalAffectedSymbols: number;
    totalAffectedFiles: number;
    maxDepth: number;
  };
  affectedSymbols: AffectedSymbol[];
  affectedFiles: string[];
}

function createSymbolId(file: string, name: string): string {
  return JSON.stringify([file, name]);
}

export function analyzeSymbolImpact(
  graph: SymbolDependencyGraph,
  targetFile: string,
  targetName: string
): SymbolImpactResult {
  const targetId = createSymbolId(targetFile, targetName);

  const targetNode = graph.nodes.find(
    (node) => node.id === targetId
  );

  if (!targetNode) {
    return {
      target: {
        id: targetId,
        file: targetFile,
        name: targetName,
      },
      summary: {
        targetFound: false,
        totalAffectedSymbols: 0,
        totalAffectedFiles: 0,
        maxDepth: 0,
      },
      affectedSymbols: [],
      affectedFiles: [],
    };
  }

  // Build a reverse dependency map.
  // Each target symbol points to the symbols that depend on it.
  const dependentsBySymbol = new Map<
    string,
    typeof graph.edges
  >();

  for (const edge of graph.edges) {
    const existing = dependentsBySymbol.get(edge.to) ?? [];
    existing.push(edge);
    dependentsBySymbol.set(edge.to, existing);
  }

  const visited = new Set<string>([targetId]);

  const queue: Array<{
    symbolId: string;
    depth: number;
  }> = [
    {
      symbolId: targetId,
      depth: 0,
    },
  ];

  const affectedSymbols: AffectedSymbol[] = [];

  // Breadth-first search finds the shortest dependency depth.
  while (queue.length > 0) {
    const current = queue.shift()!;

    const dependents =
      dependentsBySymbol.get(current.symbolId) ?? [];

    for (const edge of dependents) {
      const dependentId = edge.from;

      // Prevent circular dependencies and duplicate results.
      if (visited.has(dependentId)) {
        continue;
      }

      visited.add(dependentId);

      const dependentNode = graph.nodes.find(
        (node) => node.id === dependentId
      );

      if (!dependentNode) {
        continue;
      }

      const depth = current.depth + 1;

      affectedSymbols.push({
        id: dependentNode.id,
        file: dependentNode.file,
        name: dependentNode.name,
        depth,
      });

      queue.push({
        symbolId: dependentId,
        depth,
      });
    }
  }

  affectedSymbols.sort(
    (a, b) =>
      a.depth - b.depth ||
      a.file.localeCompare(b.file) ||
      a.name.localeCompare(b.name)
  );

  const affectedFiles = Array.from(
    new Set(affectedSymbols.map((symbol) => symbol.file))
  ).sort();

  const maxDepth = affectedSymbols.reduce(
    (maximum, symbol) => Math.max(maximum, symbol.depth),
    0
  );

  return {
    target: {
      id: targetNode.id,
      file: targetNode.file,
      name: targetNode.name,
    },
    summary: {
      targetFound: true,
      totalAffectedSymbols: affectedSymbols.length,
      totalAffectedFiles: affectedFiles.length,
      maxDepth,
    },
    affectedSymbols,
    affectedFiles,
  };
}
