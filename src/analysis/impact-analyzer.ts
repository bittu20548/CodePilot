
import type { DependencyGraph } from "./dependency-graph";

export interface ImpactAnalysis {
  targetFile: string;
  exists: boolean;
  directDependents: string[];
  indirectDependents: string[];
  affectedFiles: string[];
  summary: {
    directCount: number;
    indirectCount: number;
    totalAffected: number;
  };
}

export function analyzeImpact(
  graph: DependencyGraph,
  targetFile: string
): ImpactAnalysis {
  const normalizedTarget = targetFile.replace(/\\/g, "/");

  const targetNode = graph.nodes.find(
    (node) => node.file === normalizedTarget
  );

  if (!targetNode) {
    return {
      targetFile: normalizedTarget,
      exists: false,
      directDependents: [],
      indirectDependents: [],
      affectedFiles: [],
      summary: {
        directCount: 0,
        indirectCount: 0,
        totalAffected: 0,
      },
    };
  }

  const directDependents = new Set<string>();
  const indirectDependents = new Set<string>();

  // Track visited files to prevent infinite loops
  // when circular dependencies exist.
  const visited = new Set<string>([normalizedTarget]);

  const queue: Array<{
    file: string;
    depth: number;
  }> = [];

  // Start with files that directly import the target.
  for (const dependent of targetNode.dependents) {
    if (!visited.has(dependent)) {
      visited.add(dependent);
      directDependents.add(dependent);

      queue.push({
        file: dependent,
        depth: 1,
      });
    }
  }

  // Traverse reverse dependencies to find indirect impact.
  while (queue.length > 0) {
    const current = queue.shift()!;

    const currentNode = graph.nodes.find(
      (node) => node.file === current.file
    );

    if (!currentNode) continue;

    for (const dependent of currentNode.dependents) {
      if (visited.has(dependent)) continue;

      visited.add(dependent);

      indirectDependents.add(dependent);

      queue.push({
        file: dependent,
        depth: current.depth + 1,
      });
    }
  }

  const direct = Array.from(directDependents).sort();
  const indirect = Array.from(indirectDependents).sort();

  const affectedFiles = [...direct, ...indirect].sort();

  return {
    targetFile: normalizedTarget,
    exists: true,
    directDependents: direct,
    indirectDependents: indirect,
    affectedFiles,
    summary: {
      directCount: direct.length,
      indirectCount: indirect.length,
      totalAffected: affectedFiles.length,
    },
  };
}
