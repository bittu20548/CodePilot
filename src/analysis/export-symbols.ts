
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

  function getPropertyName(
    name: ts.PropertyName
  ): string | null {
    if (
      ts.isIdentifier(name) ||
      ts.isStringLiteral(name) ||
      ts.isNumericLiteral(name)
    ) {
      return name.text;
    }

    return null;
  }

  function getModuleExportsObject(
    expression: ts.Expression
  ): boolean {
    return (
      ts.isPropertyAccessExpression(expression) &&
      ts.isIdentifier(expression.expression) &&
      expression.expression.text === "module" &&
      expression.name.text === "exports"
    );
  }

  function extractCommonJSObject(
    object: ts.ObjectLiteralExpression
  ): void {
    for (const property of object.properties) {
      // module.exports = { getUsers }
      if (ts.isShorthandPropertyAssignment(property)) {
        add(
          property.name.text,
          property.name.text,
          null,
          "commonjs"
        );
        continue;
      }

      // module.exports = { getUsers: fetchUsers }
      if (ts.isPropertyAssignment(property)) {
        const exportedName = getPropertyName(property.name);

        if (!exportedName) continue;

        const localName = ts.isIdentifier(property.initializer)
          ? property.initializer.text
          : null;

        add(
          exportedName,
          localName,
          null,
          "commonjs"
        );
      }

      // Method-style object property:
      // module.exports = { getUsers() {} }
      if (ts.isMethodDeclaration(property)) {
        const exportedName = getPropertyName(property.name);

        if (!exportedName) continue;

        add(
          exportedName,
          exportedName,
          null,
          "commonjs"
        );
      }
    }
  }

  function visit(node: ts.Node): void {
    // ES module exported declarations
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

    // ES module named exports and re-exports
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

    // ES module export assignment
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

    // CommonJS assignments
    if (ts.isBinaryExpression(node)) {
      const left = node.left;
      const right = node.right;

      if (
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ) {
        // module.exports = { getAllUsers }
        if (getModuleExportsObject(left)) {
          if (ts.isObjectLiteralExpression(right)) {
            extractCommonJSObject(right);
          } else if (ts.isIdentifier(right)) {
            add(
              "default",
              right.text,
              null,
              "commonjs"
            );
          }
        }

        // exports.getUsers = getUsers
        // module.exports.getUsers = getUsers
        if (ts.isPropertyAccessExpression(left)) {
          const exportedName = left.name.text;

          const isExportsAssignment =
            ts.isIdentifier(left.expression) &&
            left.expression.text === "exports";

          const isModuleExportsProperty =
            ts.isPropertyAccessExpression(left.expression) &&
            getModuleExportsObject(left.expression);

          if (isExportsAssignment || isModuleExportsProperty) {
            add(
              exportedName,
              ts.isIdentifier(right) ? right.text : null,
              null,
              "commonjs"
            );
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return exports;
}
