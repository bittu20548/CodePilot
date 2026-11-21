
interface FileExport {
  file: string;
  exports: string[];
}

interface ImportRelationship {
  from: string;
  to: string | null;
  specifier: string;
  syntax: string;
  type: "internal" | "external" | "alias";
}

interface DependencyGraphInput {
  fileExports: FileExport[];
  relationships: ImportRelationship[];
}

export interface DependencyGraph {
  summary: {
    totalNodes: number;
    totalEdges: number;
    isolatedFiles: number;
  };
  nodes: Array<{
    file: string;
    dependencies: string[];
    dependents: string[];
  }>;
  edges: Array<{
    from: string;
    to: string;
    specifier: string;
    syntax: string;
  }>;
}

export function buildDependencyGraph(
  input: DependencyGraphInput
): DependencyGraph {
  const dependencies = new Map<string, Set<string>>();
  const dependents = new Map<string, Set<string>>();

  // Create a graph node for every scanned source file.
  for (const item of input.fileExports) {
    dependencies.set(item.file, new Set());
    dependents.set(item.file, new Set());
  }

  const edges: DependencyGraph["edges"] = [];

  // Build directed edges: importer -> imported file.
  for (const relationship of input.relationships) {
    if (
      relationship.type !== "internal" ||
      relationship.to === null
    ) {
      continue;
    }

    const { from, to } = relationship;

    // Ignore relationships outside the scanned node set.
    if (!dependencies.has(from) || !dependencies.has(to)) {
      continue;
    }

    dependencies.get(from)!.add(to);
    dependents.get(to)!.add(from);

    edges.push({
      from,
      to,
      specifier: relationship.specifier,
      syntax: relationship.syntax,
    });
  }

  const nodes = Array.from(dependencies.keys())
    .sort()
    .map((file) => ({
      file,
      dependencies: Array.from(dependencies.get(file)!).sort(),
      dependents: Array.from(dependents.get(file)!).sort(),
    }));

  const isolatedFiles = nodes.filter(
    (node) =>
      node.dependencies.length === 0 &&
      node.dependents.length === 0
  ).length;

  return {
    summary: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      isolatedFiles,
    },
    nodes,
    edges,
  };
}
