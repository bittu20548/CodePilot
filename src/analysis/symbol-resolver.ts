
import type { ImportBinding } from "./import-bindings";
import type { ExportSymbol } from "./export-symbols";

import { resolveRelativeModule } from "./module-resolver";

export interface SymbolResolution {
  importer: string;
  target: string | null;
  importedName: string;
  localName: string;
  status:
    | "resolved"
    | "missing-module"
    | "missing-export";
  exportKind: ExportSymbol["kind"] | null;
  isTypeOnly: boolean;
  originalFile: string | null;
  originalName: string | null;
  resolutionChain: string[];
}

interface ResolveSymbolInput {
  importer: string;
  bindings: ImportBinding[];
  fileSet: Set<string>;
  exportsByFile: Map<string, ExportSymbol[]>;
}

interface ResolvedExport {
  status: "resolved" | "missing-module" | "missing-export";
  originalFile: string | null;
  originalName: string | null;
  exportKind: ExportSymbol["kind"] | null;
  isTypeOnly: boolean;
  resolutionChain: string[];
}

function resolveExport(
  currentFile: string,
  exportedName: string,
  fileSet: Set<string>,
  exportsByFile: Map<string, ExportSymbol[]>,
  visited: Set<string>,
  chain: string[]
): ResolvedExport {
  const visitKey = `${currentFile}:${exportedName}`;

  if (visited.has(visitKey)) {
    return {
      status: "missing-export",
      originalFile: null,
      originalName: null,
      exportKind: null,
      isTypeOnly: false,
      resolutionChain: chain,
    };
  }

  const nextVisited = new Set(visited);
  nextVisited.add(visitKey);

  const currentChain = [
    ...chain,
    `${currentFile}:${exportedName}`,
  ];

  const fileExports = exportsByFile.get(currentFile) ?? [];

  const matchingExport = fileExports.find(
    (item) => item.exportedName === exportedName
  );

  if (!matchingExport) {
    // Star exports can expose symbols from another module.
    for (const starExport of fileExports) {
      if (starExport.kind !== "star-re-export") {
        continue;
      }

      if (!starExport.sourceModule) continue;

      const target = resolveRelativeModule(
        currentFile,
        starExport.sourceModule,
        fileSet
      );

      if (!target) continue;

      const result = resolveExport(
        target,
        exportedName,
        fileSet,
        exportsByFile,
        nextVisited,
        currentChain
      );

      if (result.status === "resolved") {
        return {
          ...result,
          isTypeOnly:
            result.isTypeOnly || starExport.isTypeOnly,
        };
      }
    }

    return {
      status: "missing-export",
      originalFile: null,
      originalName: null,
      exportKind: null,
      isTypeOnly: false,
      resolutionChain: currentChain,
    };
  }

  if (
    matchingExport.kind === "declaration" ||
    matchingExport.kind === "commonjs" ||
    matchingExport.kind === "default"
  ) {
    return {
      status: "resolved",
      originalFile: currentFile,
      originalName:
        matchingExport.localName ?? exportedName,
      exportKind: matchingExport.kind,
      isTypeOnly: matchingExport.isTypeOnly,
      resolutionChain: currentChain,
    };
  }

  if (matchingExport.kind === "local-re-export") {
    if (!matchingExport.localName) {
      return {
        status: "missing-export",
        originalFile: null,
        originalName: null,
        exportKind: null,
        isTypeOnly: false,
        resolutionChain: currentChain,
      };
    }

    return resolveExport(
      currentFile,
      matchingExport.localName,
      fileSet,
      exportsByFile,
      nextVisited,
      currentChain
    );
  }

  if (
    matchingExport.kind === "named-re-export" ||
    matchingExport.kind === "star-re-export"
  ) {
    if (!matchingExport.sourceModule) {
      return {
        status: "missing-export",
        originalFile: null,
        originalName: null,
        exportKind: null,
        isTypeOnly: false,
        resolutionChain: currentChain,
      };
    }

    const target = resolveRelativeModule(
      currentFile,
      matchingExport.sourceModule,
      fileSet
    );

    if (!target) {
      return {
        status: "missing-module",
        originalFile: null,
        originalName: null,
        exportKind: null,
        isTypeOnly: matchingExport.isTypeOnly,
        resolutionChain: currentChain,
      };
    }

    const result = resolveExport(
      target,
      matchingExport.localName ?? exportedName,
      fileSet,
      exportsByFile,
      nextVisited,
      currentChain
    );

    return {
      ...result,
      isTypeOnly:
        result.isTypeOnly || matchingExport.isTypeOnly,
    };
  }

  // Namespace re-exports identify a module namespace,
  // not a specific function or declaration.
  if (matchingExport.kind === "namespace-re-export") {
    return {
      status: "resolved",
      originalFile: null,
      originalName: "*",
      exportKind: "namespace-re-export",
      isTypeOnly: matchingExport.isTypeOnly,
      resolutionChain: currentChain,
    };
  }

  return {
    status: "missing-export",
    originalFile: null,
    originalName: null,
    exportKind: null,
    isTypeOnly: false,
    resolutionChain: currentChain,
  };
}

export function resolveImportedSymbols(
  input: ResolveSymbolInput
): SymbolResolution[] {
  const {
    importer,
    bindings,
    fileSet,
    exportsByFile,
  } = input;

  return bindings.map((binding) => {
    const target = resolveRelativeModule(
      importer,
      binding.moduleSpecifier,
      fileSet
    );

    if (!target) {
      return {
        importer,
        target: null,
        importedName: binding.importedName,
        localName: binding.localName,
        status: "missing-module",
        exportKind: null,
        isTypeOnly: binding.isTypeOnly,
        originalFile: null,
        originalName: null,
        resolutionChain: [],
      };
    }

    if (binding.kind === "namespace") {
      return {
        importer,
        target,
        importedName: "*",
        localName: binding.localName,
        status: "resolved",
        exportKind: "namespace-re-export",
        isTypeOnly: binding.isTypeOnly,
        originalFile: null,
        originalName: "*",
        resolutionChain: [target],
      };
    }

    const resolution = resolveExport(
      target,
      binding.importedName,
      fileSet,
      exportsByFile,
      new Set(),
      []
    );

    return {
      importer,
      target,
      importedName: binding.importedName,
      localName: binding.localName,
      status: resolution.status,
      exportKind: resolution.exportKind,
      isTypeOnly:
        binding.isTypeOnly || resolution.isTypeOnly,
      originalFile: resolution.originalFile,
      originalName: resolution.originalName,
      resolutionChain: resolution.resolutionChain,
    };
  });
}
