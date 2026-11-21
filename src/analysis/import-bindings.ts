
import * as ts from "typescript";

export interface ImportBinding {
  moduleSpecifier: string;
  importedName: string;
  localName: string;
  kind: "named" | "default" | "namespace";
  isTypeOnly: boolean;
}

export function extractImportBindings(
  sourceFile: ts.SourceFile
): ImportBinding[] {
  const bindings: ImportBinding[] = [];

  function visit(node: ts.Node): void {
    // ES module imports
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const moduleSpecifier = node.moduleSpecifier.text;
      const importClause = node.importClause;

      if (!importClause) return;

      if (importClause.name) {
        bindings.push({
          moduleSpecifier,
          importedName: "default",
          localName: importClause.name.text,
          kind: "default",
          isTypeOnly: importClause.isTypeOnly,
        });
      }

      const namedBindings = importClause.namedBindings;

      if (namedBindings) {
        if (ts.isNamespaceImport(namedBindings)) {
          bindings.push({
            moduleSpecifier,
            importedName: "*",
            localName: namedBindings.name.text,
            kind: "namespace",
            isTypeOnly: importClause.isTypeOnly,
          });
        }

        if (ts.isNamedImports(namedBindings)) {
          for (const element of namedBindings.elements) {
            bindings.push({
              moduleSpecifier,
              importedName:
                element.propertyName?.text ?? element.name.text,
              localName: element.name.text,
              kind: "named",
              isTypeOnly:
                importClause.isTypeOnly || element.isTypeOnly,
            });
          }
        }
      }
    }

    // CommonJS imports:
    // const { getUsers } = require("./user");
    // const { getUsers: fetchUsers } = require("./user");
    // const user = require("./user");
    if (ts.isVariableDeclaration(node)) {
      const initializer = node.initializer;

      if (
        initializer &&
        ts.isCallExpression(initializer) &&
        ts.isIdentifier(initializer.expression) &&
        initializer.expression.text === "require" &&
        initializer.arguments.length === 1 &&
        ts.isStringLiteral(initializer.arguments[0])
      ) {
        const moduleSpecifier =
          initializer.arguments[0].text;

        if (ts.isObjectBindingPattern(node.name)) {
          for (const element of node.name.elements) {
            if (element.dotDotDotToken) continue;

            const importedName =
              element.propertyName &&
              ts.isIdentifier(element.propertyName)
                ? element.propertyName.text
                : ts.isIdentifier(element.name)
                  ? element.name.text
                  : null;

            if (!importedName || !ts.isIdentifier(element.name)) {
              continue;
            }

            bindings.push({
              moduleSpecifier,
              importedName,
              localName: element.name.text,
              kind: "named",
              isTypeOnly: false,
            });
          }
        } else if (ts.isIdentifier(node.name)) {
          bindings.push({
            moduleSpecifier,
            importedName: "*",
            localName: node.name.text,
            kind: "namespace",
            isTypeOnly: false,
          });
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return bindings;
}
