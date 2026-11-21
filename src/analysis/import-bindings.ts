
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
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const moduleSpecifier = node.moduleSpecifier.text;
      const importClause = node.importClause;

      if (!importClause) {
        // Side-effect import: import "./setup"
        return;
      }

      // Default import:
      // import User from "./user"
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
        // Namespace import:
        // import * as Users from "./user"
        if (ts.isNamespaceImport(namedBindings)) {
          bindings.push({
            moduleSpecifier,
            importedName: "*",
            localName: namedBindings.name.text,
            kind: "namespace",
            isTypeOnly: importClause.isTypeOnly,
          });
        }

        // Named imports:
        // import { getAllUsers } from "./user"
        // import { getAllUsers as fetchUsers } from "./user"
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

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return bindings;
}
