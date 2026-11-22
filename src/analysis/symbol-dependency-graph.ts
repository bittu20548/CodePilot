import type { SymbolResolution } from "./symbol-resolver";

export interface SymbolDependencyNode {
  id: string;
  file: string;
  name: string;
}

export interface SymbolDependencyEdge {
  from: string;
  to: string;
  importer: string;
  target: string;
  localName: string;
  importedName: string;
}

export interface UnresolvedSymbolDependency {
  importer: string;
  target: string | null;
  localName: string;
  importedName: string;
  status: "missing-module" | "missing-export";
}

export interface SymbolDependencyGraph {
  summary: {
    totalNodes: number;
    totalEdges: number;
    resolvedImports: number;
    unresolvedImports: number;
  };
  nodes: SymbolDependencyNode[];
  edges: SymbolDependencyEdge[];
  unresolved: UnresolvedSymbolDependency[];
}

function createSymbolId(file: string, name: string): string {
  return JSON.stringify([file, name]);
}

export function buildSymbolDependencyGraph(
  resolutions: SymbolResolution[]
): SymbolDependencyGraph {
  const nodes = new Map<string, SymbolDependencyNode>();
  const edges = new Map<string, SymbolDependencyEdge>();

  const unresolved: UnresolvedSymbolDependency[] = [];

  let resolvedImports = 0;

  for (const resolution of resolutions) {
    if (
      resolution.status !== "resolved" ||
      !resolution.originalFile ||
      !resolution.originalName
    ) {
      unresolved.push({
        importer: resolution.importer,
        target: resolution.target,
        localName: resolution.localName,
        importedName: resolution.importedName,
        status:
          resolution.status === "resolved"
            ? "missing-export"
            : resolution.status,
      });

      continue;
    }

    resolvedImports++;

    const from = createSymbolId(
      resolution.importer,
      resolution.localName
    );

    const to = createSymbolId(
      resolution.originalFile,
      resolution.originalName
    );

    nodes.set(from, {
      id: from,
      file: resolution.importer,
      name: resolution.localName,
    });

    nodes.set(to, {
      id: to,
      file: resolution.originalFile,
      name: resolution.originalName,
    });

    const edgeId = JSON.stringify([from, to]);

    edges.set(edgeId, {
      from,
      to,
      importer: resolution.importer,
      target: resolution.originalFile,
      localName: resolution.localName,
      importedName: resolution.importedName,
    });
  }

  const sortedNodes = Array.from(nodes.values()).sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.name.localeCompare(b.name)
  );

  const sortedEdges = Array.from(edges.values()).sort(
    (a, b) =>
      a.importer.localeCompare(b.importer) ||
      a.localName.localeCompare(b.localName)
  );

  unresolved.sort(
    (a, b) =>
      a.importer.localeCompare(b.importer) ||
      a.localName.localeCompare(b.localName)
  );

  return {
    summary: {
      totalNodes: sortedNodes.length,
      totalEdges: sortedEdges.length,
      resolvedImports,
      unresolvedImports: unresolved.length,
    },
    nodes: sortedNodes,
    edges: sortedEdges,
    unresolved,
  };
}
