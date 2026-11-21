
import * as ts from "typescript";

export interface ExportSymbol {
  exportedName: string;
  localName: string | null;
  sourceModule: string | null;
  kind:
    | "declaration"
    | "local-re-export"
    | "named-re-export"
    | "namespace-re-export"
    | "star-re-export"
    | "default"
    | "commonjs";
  isTypeOnly: boolean;
}

export function extractExportSymbols(
  sourceFile: ts.SourceFile
): ExportSymbol[] {
  const exports: ExportSymbol[] = [];

  function add(
    exportedName: string,
    localName: string | null,
    sourceModule: string | null,
    kind: ExportSymbol["kind"],
    isTypeOnly = false
  ): void {
    exports.push({
      exportedName,
      localName,
      sourceModule,
      kind,
      isTypeOnly,
    });
  }

  function getDeclarationNames(
    statement: ts.Statement
  ): string[] {
    if (
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isEnumDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isModuleDeclaration(statement)
    ) {
      return statement.name && ts.isIdentifier(statement.name)
        ? [statement.name.text]
        : [];
    }

    if (ts.isVariableStatement(statement)) {
      const names: string[] = [];

      for (const declaration of statement.declarationList.declarations) {
        function collect(name: ts.BindingName): void {
          if (ts.isIdentifier(name)) {
            names.push(name.text);
            return;
          }

          for (const element of name.elements) {
            if (ts.isOmittedExpression(element)) continue;
            collect(element.name);
          }
        }

        collect(declaration.name);
      }

      return names;
    }

    return [];
  }

  function visit(node: ts.Node): void {
    // Direct declarations:
    // export function getUsers() {}
    // export const users = [];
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
          add(
            "default",
            getDeclarationNames(node)[0] ?? null,
            null,
            "default"
          );
        } else {
          for (const name of getDeclarationNames(node)) {
            add(name, name, null, "declaration");
          }
        }
      }
    }

    // Named exports and re-exports:
    // export { getUsers as fetchUsers }
    // export { getUsers as fetchUsers } from "./user"
    // export * from "./user"
    if (ts.isExportDeclaration(node)) {
      const moduleSpecifier =
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
          ? node.moduleSpecifier.text
          : null;

      const clause = node.exportClause;

      if (!clause) {
        if (moduleSpecifier) {
          add(
            "*",
            null,
            moduleSpecifier,
            "star-re-export",
            node.isTypeOnly
          );
        }
      } else if (ts.isNamedExports(clause)) {
        for (const element of clause.elements) {
          const originalName =
            element.propertyName?.text ?? element.name.text;

          const exportedName = element.name.text;

          if (moduleSpecifier) {
            add(
              exportedName,
              originalName,
              moduleSpecifier,
              "named-re-export",
              node.isTypeOnly || element.isTypeOnly
            );
          } else {
            add(
              exportedName,
              originalName,
              null,
              "local-re-export",
              node.isTypeOnly || element.isTypeOnly
            );
          }
        }
      } else if (ts.isNamespaceExport(clause) && moduleSpecifier) {
        add(
          clause.name.text,
          null,
          moduleSpecifier,
          "namespace-re-export",
          node.isTypeOnly
        );
      }
    }

    // export default expression
    // export = expression
    if (ts.isExportAssignment(node)) {
      add(
        node.isExportEquals ? "export=" : "default",
        ts.isIdentifier(node.expression)
          ? node.expression.text
          : null,
        null,
        node.isExportEquals ? "commonjs" : "default"
      );
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return exports;
}
