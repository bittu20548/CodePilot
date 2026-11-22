import fs from "node:fs/promises";
import path from "node:path";
import * as ts from "typescript";
import { z } from "zod";
import {
  buildSymbolDependencyGraph,
} from "../analysis/symbol-dependency-graph";
import { resolveWorkspacePath } from "../security/workspace";
import { extractImportBindings } from "../analysis/import-bindings";
import { extractExportSymbols } from "../analysis/export-symbols";
import {
  resolveImportedSymbols,
  type SymbolResolution,
} from "../analysis/symbol-resolver";
import type { ExportSymbol } from "../analysis/export-symbols";
import type { ImportBinding } from "../analysis/import-bindings";

const schema = z.object({
  path: z.string().min(1).max(500),
});

const extensions = [
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
];

const ignoredDirectories = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  "vendor",
]);

const MAX_FILES = 1000;
const MAX_DEPTH = 8;
const MAX_FILE_SIZE = 1024 * 1024;

interface ImportReference {
  specifier: string;
  syntax: string;
}

function getScriptKind(filePath: string): ts.ScriptKind {
  const extension = path.extname(filePath).toLowerCase();

  if (extension === ".tsx") return ts.ScriptKind.TSX;
  if (extension === ".jsx") return ts.ScriptKind.JSX;

  if (
    extension === ".ts" ||
    extension === ".mts" ||
    extension === ".cts"
  ) {
    return ts.ScriptKind.TS;
  }

  return ts.ScriptKind.JS;
}

function getStringValue(
  node: ts.Expression
): string | null {
  if (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node)
  ) {
    return node.text;
  }

  return null;
}

function extractImports(
  sourceFile: ts.SourceFile
): ImportReference[] {
  const imports: ImportReference[] = [];

  function addImport(
    specifier: string | null,
    syntax: string
  ): void {
    if (!specifier) return;

    imports.push({
      specifier,
      syntax,
    });
  }

  function visit(node: ts.Node): void {
    // ES module imports:
    // import { something } from "./file"
    if (ts.isImportDeclaration(node)) {
      const specifier = getStringValue(
        node.moduleSpecifier as ts.Expression
      );

      addImport(specifier, "import");
    }

    // Re-exports:
    // export { something } from "./file"
    // export * from "./file"
    if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) {
        const specifier = getStringValue(
          node.moduleSpecifier as ts.Expression
        );

        addImport(specifier, "export-from");
      }
    }

    // CommonJS:
    // const file = require("./file")
    if (ts.isCallExpression(node)) {
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        node.arguments.length === 1
      ) {
        addImport(
          getStringValue(node.arguments[0]),
          "require"
        );
      }

      // Dynamic import:
      // await import("./file")
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1
      ) {
        addImport(
          getStringValue(node.arguments[0]),
          "dynamic-import"
        );
      }
    }

    // TypeScript import type:
    // type User = import("./user").User
    if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument)) {
        addImport(
          getStringValue(node.argument.literal as ts.Expression),
          "import-type"
        );
      }
    }

    // TypeScript import equals:
    // import user = require("./user")
    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const expression = node.moduleReference.expression;

      if (expression) {
        addImport(
          getStringValue(expression),
          "require"
        );
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  // Remove duplicate references.
  return Array.from(
    new Map(
      imports.map((item) => [
        `${item.syntax}:${item.specifier}`,
        item,
      ])
    ).values()
  );
}

function getNameText(
  name: ts.PropertyName | ts.BindingName | ts.DeclarationName | undefined
): string[] {
  if (!name) return [];

  if (ts.isIdentifier(name)) {
    return [name.text];
  }

  if (
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
  ) {
    return [name.text];
  }

  if (ts.isObjectBindingPattern(name)) {
    return name.elements.flatMap((element) =>
      getNameText(element.name)
    );
  }

  if (ts.isArrayBindingPattern(name)) {
    return name.elements.flatMap((element) => {
      if (ts.isOmittedExpression(element)) return [];
      return getNameText(element.name);
    });
  }

  return [];
}

function getPropertyName(
  name: ts.PropertyName | undefined
): string | null {
  if (!name) return null;

  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
  ) {
    return name.text;
  }

  if (
    ts.isComputedPropertyName(name) &&
    (
      ts.isStringLiteral(name.expression) ||
      ts.isNumericLiteral(name.expression)
    )
  ) {
    return name.expression.text;
  }

  return null;
}

function isModuleExports(
  expression: ts.Expression
): boolean {
  return (
    ts.isPropertyAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === "module" &&
    expression.name.text === "exports"
  );
}

function getCommonJsObjectExports(
  expression: ts.Expression
): string[] {
  if (!ts.isObjectLiteralExpression(expression)) {
    return [];
  }

  const names: string[] = [];

  for (const property of expression.properties) {
    if (ts.isSpreadAssignment(property)) {
      continue;
    }

    if (
      ts.isPropertyAssignment(property) ||
      ts.isMethodDeclaration(property) ||
      ts.isGetAccessorDeclaration(property) ||
      ts.isSetAccessorDeclaration(property)
    ) {
      const name = getPropertyName(property.name);

      if (name) names.push(name);
      continue;
    }

    if (ts.isShorthandPropertyAssignment(property)) {
      names.push(property.name.text);
    }
  }

  return names;
}

function extractExports(
  sourceFile: ts.SourceFile
): string[] {
  const exports = new Set<string>();

  function addDeclarationNames(
    statement: ts.Statement
  ): void {
    if (ts.isFunctionDeclaration(statement)) {
      getNameText(statement.name).forEach((name) =>
        exports.add(name)
      );
      return;
    }

    if (ts.isClassDeclaration(statement)) {
      getNameText(statement.name).forEach((name) =>
        exports.add(name)
      );
      return;
    }

    if (ts.isEnumDeclaration(statement)) {
      exports.add(statement.name.text);
      return;
    }

    if (ts.isInterfaceDeclaration(statement)) {
      exports.add(statement.name.text);
      return;
    }

    if (ts.isTypeAliasDeclaration(statement)) {
      exports.add(statement.name.text);
      return;
    }

    if (ts.isModuleDeclaration(statement)) {
      getNameText(statement.name).forEach((name) =>
        exports.add(name)
      );
      return;
    }

    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        getNameText(declaration.name).forEach((name) =>
          exports.add(name)
        );
      }
    }
  }

  function visit(node: ts.Node): void {
    // export { foo, bar as baz }
    // export * from "./file"
    if (ts.isExportDeclaration(node)) {
      const clause = node.exportClause;

      if (!clause) {
        if (node.moduleSpecifier) {
          exports.add("*");
        }
      } else if (ts.isNamedExports(clause)) {
        for (const element of clause.elements) {
          exports.add(element.name.text);
        }
      } else if (ts.isNamespaceExport(clause)) {
        exports.add(clause.name.text);
      }
    }

    // export default something
    // export = something
    if (ts.isExportAssignment(node)) {
      exports.add(node.isExportEquals ? "export=" : "default");
    }

    // export function foo() {}
    // export class User {}
    // export const users = []
    if (ts.isStatement(node) && ts.canHaveModifiers(node)) {
      const modifiers = ts.getModifiers(node) ?? [];

      const hasExport = modifiers.some(
        (modifier) =>
          modifier.kind === ts.SyntaxKind.ExportKeyword
      );

      const hasDefault = modifiers.some(
        (modifier) =>
          modifier.kind === ts.SyntaxKind.DefaultKeyword
      );

      if (hasExport) {
        if (hasDefault) {
          exports.add("default");
        }

        addDeclarationNames(node);
      }
    }

    // CommonJS exports:
    // module.exports = { getUsers, UserService }
    // exports.getUsers = getUsers
    // module.exports.getUsers = getUsers
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const left = node.left;
      const right = node.right;

      if (isModuleExports(left)) {
        exports.add("module.exports");

        for (const name of getCommonJsObjectExports(right)) {
          exports.add(name);
        }
      }

      if (ts.isPropertyAccessExpression(left)) {
        if (
          ts.isIdentifier(left.expression) &&
          left.expression.text === "exports"
        ) {
          exports.add(left.name.text);
        }

        if (isModuleExports(left.expression)) {
          exports.add(left.name.text);
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return Array.from(exports);
}

function resolveRelativeImport(
  importer: string,
  specifier: string,
  fileSet: Set<string>
): string | null {
  const base = path.posix.normalize(
    path.posix.join(
      path.posix.dirname(importer),
      specifier
    )
  );

  const candidates = [base];

  for (const extension of extensions) {
    candidates.push(base + extension);

    candidates.push(
      path.posix.join(
        base,
        "index" + extension
      )
    );
  }

  for (const candidate of candidates) {
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

export const importExportAnalyzerTool = {
  name: "analyze_imports_exports",

  description:
    "Analyze source code imports, exports, and relationships between repository files using TypeScript AST parsing.",

  schema,

  async execute(input: unknown) {
    const { path: projectPath } = schema.parse(input);

    const rootPath = await resolveWorkspacePath(projectPath);
    const rootStats = await fs.stat(rootPath);

    if (!rootStats.isDirectory()) {
      throw new Error("Project path must be a directory");
    }

    const files: string[] = [];

    let skippedLargeFiles = 0;
    let stoppedEarly = false;

    async function scan(
      directory: string,
      relativeDirectory: string,
      depth: number
    ): Promise<void> {
      if (depth > MAX_DEPTH || files.length >= MAX_FILES) {
        stoppedEarly = true;
        return;
      }

      const entries = await fs.readdir(directory, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (files.length >= MAX_FILES) {
          stoppedEarly = true;
          return;
        }

        if (entry.isSymbolicLink()) continue;

        const relativePath = relativeDirectory
          ? `${relativeDirectory}/${entry.name}`
          : entry.name;

        const absolutePath = path.join(
          directory,
          entry.name
        );

        if (entry.isDirectory()) {
          if (ignoredDirectories.has(entry.name)) {
            continue;
          }

          await scan(
            absolutePath,
            relativePath,
            depth + 1
          );

          continue;
        }

        if (!entry.isFile()) continue;

        if (!extensions.includes(path.extname(entry.name))) {
          continue;
        }

        files.push(relativePath);
      }
    }

    await scan(rootPath, "", 0);

    const fileSet = new Set(files);

    const relationships: Array<{
      from: string;
      to: string | null;
      specifier: string;
      syntax: string;
      type: "internal" | "external" | "alias";
    }> = [];

    const fileExports: Array<{
      file: string;
      exports: string[];
    }> = [];
    // Detailed metadata used by symbol resolution.
const analyzedFileSet = new Set<string>();

const bindingsByFile = new Map<
  string,
  ImportBinding[]
>();

const exportsByFile = new Map<
  string,
  ExportSymbol[]
>();

    for (const file of files) {
      const absolutePath = await resolveWorkspacePath(
        `${projectPath}/${file}`
      );

      const stats = await fs.stat(absolutePath);

      if (!stats.isFile()) continue;

      if (stats.size > MAX_FILE_SIZE) {
        skippedLargeFiles++;
        continue;
      }

      const source = await fs.readFile(
        absolutePath,
        "utf-8"
      );

      const sourceFile = ts.createSourceFile(
        file,
        source,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(file)
      );

        const imports = extractImports(sourceFile);
const exports = extractExports(sourceFile);

// Extract detailed symbol information
// from the same AST.
const importBindings =
  extractImportBindings(sourceFile);

const exportSymbols =
  extractExportSymbols(sourceFile);

// Store metadata for later resolution.
analyzedFileSet.add(file);

bindingsByFile.set(
  file,
  importBindings
);

exportsByFile.set(
  file,
  exportSymbols
);
      fileExports.push({
        file,
        exports,
      });

      for (const item of imports) {
        let type: "internal" | "external" | "alias";
        let target: string | null = null;

        if (item.specifier.startsWith(".")) {
          type = "internal";

          target = resolveRelativeImport(
            file,
            item.specifier,
            fileSet
          );
        } else if (
          item.specifier.startsWith("@/") ||
          item.specifier.startsWith("~/") ||
          item.specifier.startsWith("/")
        ) {
          type = "alias";
        } else {
          type = "external";
        }

        relationships.push({
          from: file,
          to: target,
          specifier: item.specifier,
          syntax: item.syntax,
          type,
        });
      }
    }
    // Resolve imported symbols across the repository.
const symbolResolutions: SymbolResolution[] = [];

for (const [importer, bindings] of bindingsByFile) {
  const resolutions = resolveImportedSymbols({
    importer,
    bindings,
    fileSet: analyzedFileSet,
    exportsByFile,
  });

  symbolResolutions.push(...resolutions);
}

const resolvedSymbols = symbolResolutions.filter(
  (item) => item.status === "resolved"
).length;

const missingModules = symbolResolutions.filter(
  (item) => item.status === "missing-module"
).length;

const missingExports = symbolResolutions.filter(
  (item) => item.status === "missing-export"
).length;
const symbolDependencyGraph =
  buildSymbolDependencyGraph(symbolResolutions);
    const internalCount = relationships.filter(
      (item) => item.type === "internal"
    ).length;

    const externalCount = relationships.filter(
      (item) => item.type === "external"
    ).length;

    const unresolvedCount = relationships.filter(
      (item) =>
        item.type === "internal" &&
        item.to === null
    ).length;

    return {
      project: projectPath,

      summary: {
        scannedFiles: files.length,
        totalRelationships: relationships.length,
        resolvedSymbols,
           missingModules,
           missingExports,
        internalImports: internalCount,
        externalImports: externalCount,
        unresolvedImports: unresolvedCount,
        filesWithExports: fileExports.filter(
          (item) => item.exports.length > 0
        ).length,
        skippedLargeFiles,
        stoppedEarly,
      },

      relationships,
      fileExports,
      symbolAnalysis: {
  summary: {
    totalImports: symbolResolutions.length,
    resolvedSymbols,
    missingModules,
    missingExports,
  },
  resolutions: symbolResolutions,
  dependencyGraph: symbolDependencyGraph,
},

      note:
        "AST-based static analysis. Dynamic runtime imports, configuration-dependent aliases, and unresolved paths may require additional resolution.",
    };
  },
};