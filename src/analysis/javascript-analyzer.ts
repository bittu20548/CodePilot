
import * as ts from "typescript";

export interface FunctionEvidence {
  name: string;
  file: string;
  kind: "function" | "arrow" | "class-method";
  declarationLine: number;
  parameters: string[];
  isAsync: boolean;
  returnLine?: number;
  returnExpression?: string;
  commentsPresent: boolean;
  directlyExported: boolean;
  containingClass?: string;
  containingClassExported: boolean;
  dependencies: string[];
  relatedDeclaration?: string;
}

type FunctionNode =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration;

interface FunctionCandidate {
  node: FunctionNode;
  name: string;
  kind: FunctionEvidence["kind"];
  containingClass?: ts.ClassDeclaration | ts.ClassExpression;
}

function isFunctionNode(node: ts.Node): node is FunctionNode {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

function isClassNode(
  node: ts.Node
): node is ts.ClassDeclaration | ts.ClassExpression {
  return (
    ts.isClassDeclaration(node) ||
    ts.isClassExpression(node)
  );
}

function getName(node: ts.Node | undefined): string | undefined {
  if (!node) return undefined;

  if (
    ts.isIdentifier(node) ||
    ts.isStringLiteral(node) ||
    ts.isNumericLiteral(node)
  ) {
    return node.text;
  }

  return undefined;
}

function getLine(
  sourceFile: ts.SourceFile,
  position: number
): number {
  return (
    sourceFile.getLineAndCharacterOfPosition(position).line + 1
  );
}

function hasModifier(
  node: ts.Node,
  kind: ts.SyntaxKind
): boolean {
  if (!ts.canHaveModifiers(node)) {
    return false;
  }

  return (
    ts.getModifiers(node)?.some(
      (modifier) => modifier.kind === kind
    ) ?? false
  );
}

function detectComments(sourceFile: ts.SourceFile): boolean {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    sourceFile.text
  );

  let token = scanner.scan();

  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      return true;
    }

    token = scanner.scan();
  }

  return false;
}

function getContainingClass(
  node: ts.Node
): ts.ClassDeclaration | ts.ClassExpression | undefined {
  const parent = node.parent;

  if (isClassNode(parent)) {
    return parent;
  }

  return undefined;
}

function getClassName(
  node: ts.ClassDeclaration | ts.ClassExpression
): string {
  return node.name?.text ?? "AnonymousClass";
}

function getCandidates(
  sourceFile: ts.SourceFile
): FunctionCandidate[] {
  const candidates: FunctionCandidate[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name
    ) {
      candidates.push({
        node,
        name: node.name.text,
        kind: "function",
      });
    }

    if (ts.isVariableDeclaration(node)) {
      const name = getName(node.name);

      if (name && node.initializer) {
        if (ts.isArrowFunction(node.initializer)) {
          candidates.push({
            node: node.initializer,
            name,
            kind: "arrow",
          });
        } else if (
          ts.isFunctionExpression(node.initializer)
        ) {
          candidates.push({
            node: node.initializer,
            name,
            kind: "function",
          });
        }
      }
    }

    if (
      ts.isMethodDeclaration(node) &&
      node.name
    ) {
      const containingClass = getContainingClass(node);

      candidates.push({
        node,
        name: getName(node.name) ?? node.name.getText(sourceFile),
        kind: "class-method",
        containingClass,
      });
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return candidates;
}

function getParameterNames(node: FunctionNode): string[] {
  return node.parameters.map((parameter) => {
    if (ts.isIdentifier(parameter.name)) {
      return parameter.name.text;
    }

    return parameter.name.getText();
  });
}

function collectDeclaredNames(
  body: ts.Node,
  parameters: readonly ts.ParameterDeclaration[]
): Set<string> {
  const declared = new Set<string>();

  function addBindingName(name: ts.BindingName): void {
    if (ts.isIdentifier(name)) {
      declared.add(name.text);
      return;
    }

    if (ts.isObjectBindingPattern(name)) {
      for (const element of name.elements) {
        if (!ts.isOmittedExpression(element)) {
          addBindingName(element.name);
        }
      }
      return;
    }

    if (ts.isArrayBindingPattern(name)) {
      for (const element of name.elements) {
        if (!ts.isOmittedExpression(element)) {
          addBindingName(element.name);
        }
      }
    }
  }

  for (const parameter of parameters) {
    addBindingName(parameter.name);
  }

  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node)) {
      addBindingName(node.name);
    }

    if (
      ts.isFunctionDeclaration(node) &&
      node.name
    ) {
      declared.add(node.name.text);
    }

    if (
      ts.isClassDeclaration(node) &&
      node.name
    ) {
      declared.add(node.name.text);
    }

    if (ts.isCatchClause(node) && node.variableDeclaration) {
      addBindingName(node.variableDeclaration.name);
    }

    if (isFunctionNode(node) && node !== body) {
      for (const parameter of node.parameters) {
        addBindingName(parameter.name);
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(body);

  return declared;
}

function collectDependencies(
  body: ts.Node,
  parameters: readonly ts.ParameterDeclaration[]
): string[] {
  const declared = collectDeclaredNames(body, parameters);

  const globals = new Set([
    "console",
    "Math",
    "JSON",
    "Date",
    "Array",
    "Object",
    "String",
    "Number",
    "Boolean",
    "Promise",
    "Set",
    "Map",
    "Error",
    "RegExp",
    "parseInt",
    "parseFloat",
    "isNaN",
    "undefined",
    "NaN",
    "Infinity",
    "require",
    "module",
    "exports",
    "process",
    "Buffer",
    "setTimeout",
    "setInterval",
    "clearTimeout",
    "clearInterval",
  ]);

  const dependencies = new Set<string>();

  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;

      const isPropertyName =
        (
          ts.isPropertyAccessExpression(parent) &&
          parent.name === node
        ) ||
        (
          ts.isPropertyAssignment(parent) &&
          parent.name === node
        ) ||
        (
          ts.isMethodDeclaration(parent) &&
          parent.name === node
        ) ||
        (
          ts.isPropertyDeclaration(parent) &&
          parent.name === node
        ) ||
        (
          ts.isPropertySignature(parent) &&
          parent.name === node
        );

      const isDeclarationName =
        (
          ts.isVariableDeclaration(parent) &&
          parent.name === node
        ) ||
        (
          ts.isParameter(parent) &&
          parent.name === node
        ) ||
        (
          ts.isFunctionDeclaration(parent) &&
          parent.name === node
        ) ||
        (
          ts.isClassDeclaration(parent) &&
          parent.name === node
        );

      if (
        !isPropertyName &&
        !isDeclarationName &&
        !declared.has(node.text) &&
        !globals.has(node.text)
      ) {
        dependencies.add(node.text);
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(body);

  return [...dependencies];
}

function getReturnEvidence(
  node: FunctionNode,
  sourceFile: ts.SourceFile
): {
  line?: number;
  expression?: string;
} {
  const body = node.body;

  if (!body) {
    return {};
  }

  // Arrow functions can return an expression directly.
  if (!ts.isBlock(body)) {
    return {
      line: getLine(sourceFile, body.getStart(sourceFile)),
      expression: body.getText(sourceFile),
    };
  }

  let returnLine: number | undefined;
  let returnExpression: string | undefined;

  function visit(current: ts.Node): void {
    if (
      current !== body &&
      isFunctionNode(current)
    ) {
      return;
    }

    if (
      ts.isReturnStatement(current) &&
      current.expression &&
      returnLine === undefined
    ) {
      returnLine = getLine(
        sourceFile,
        current.getStart(sourceFile)
      );

      returnExpression = current.expression.getText(sourceFile);
    }

    ts.forEachChild(current, visit);
  }

  visit(body);

  return {
    line: returnLine,
    expression: returnExpression,
  };
}

function objectHasName(
  expression: ts.Expression,
  targetName: string
): boolean {
  if (!ts.isObjectLiteralExpression(expression)) {
    return false;
  }

  return expression.properties.some((property) => {
    if (
      ts.isShorthandPropertyAssignment(property)
    ) {
      return property.name.text === targetName;
    }

    if (ts.isPropertyAssignment(property)) {
      return getName(property.name) === targetName;
    }

    return false;
  });
}

function isCommonJsExported(
  sourceFile: ts.SourceFile,
  targetName: string
): boolean {
  let found = false;

  function visit(node: ts.Node): void {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const left = node.left;

      if (
        ts.isPropertyAccessExpression(left) &&
        left.expression.getText(sourceFile) === "module" &&
        left.name.text === "exports"
      ) {
        if (
          ts.isIdentifier(node.right) &&
          node.right.text === targetName
        ) {
          found = true;
        }

        if (objectHasName(node.right, targetName)) {
          found = true;
        }
      }

      if (
        ts.isPropertyAccessExpression(left) &&
        left.expression.getText(sourceFile) === "exports" &&
        left.name.text === targetName
      ) {
        found = true;
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return found;
}

function isNamedExported(
  sourceFile: ts.SourceFile,
  targetName: string
): boolean {
  let found = false;

  function visit(node: ts.Node): void {
    if (
      ts.isExportDeclaration(node) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
    ) {
      for (const element of node.exportClause.elements) {
        if (
          element.name.text === targetName ||
          element.propertyName?.text === targetName
        ) {
          found = true;
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return found;
}

function isDirectlyExported(
  node: FunctionNode,
  sourceFile: ts.SourceFile,
  name: string
): boolean {
  if (
    hasModifier(node, ts.SyntaxKind.ExportKeyword) ||
    hasModifier(node, ts.SyntaxKind.DefaultKeyword)
  ) {
    return true;
  }

  if (
    isCommonJsExported(sourceFile, name) ||
    isNamedExported(sourceFile, name)
  ) {
    return true;
  }

  // Check exported variable declarations.
  const parent = node.parent;

  if (
    ts.isVariableDeclaration(parent) &&
    ts.isVariableDeclarationList(parent.parent) &&
    ts.isVariableStatement(parent.parent.parent)
  ) {
    return hasModifier(
      parent.parent.parent,
      ts.SyntaxKind.ExportKeyword
    );
  }

  return false;
}

function isClassExported(
  classNode: ts.ClassDeclaration | ts.ClassExpression,
  sourceFile: ts.SourceFile
): boolean {
  if (
    hasModifier(classNode, ts.SyntaxKind.ExportKeyword) ||
    hasModifier(classNode, ts.SyntaxKind.DefaultKeyword)
  ) {
    return true;
  }

  const className = classNode.name?.text;

  if (!className) {
    return false;
  }

  return isCommonJsExported(sourceFile, className);
}

function findRelatedDeclaration(
  sourceFile: ts.SourceFile,
  identifier: string
): string | undefined {
  let result: string | undefined;

  for (const statement of sourceFile.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.name.text === identifier
        ) {
          result = declaration.getText(sourceFile);
          return result;
        }
      }
    }
  }

  return result;
}

export function analyzeFunction(
  source: string,
  file: string,
  functionName: string
): FunctionEvidence | null {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true
  );

  const candidates = getCandidates(sourceFile);

  const candidate = candidates.find(
    (item) => item.name === functionName
  );

  if (!candidate) {
    return null;
  }

  const { node, name, kind, containingClass } = candidate;

  const body = node.body ?? node;

  const returnEvidence = getReturnEvidence(
    node,
    sourceFile
  );

  const directlyExported = isDirectlyExported(
    node,
    sourceFile,
    name
  );

  const containingClassExported = containingClass
    ? isClassExported(containingClass, sourceFile)
    : false;

  const returnedIdentifier =
    returnEvidence.expression &&
    /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(
      returnEvidence.expression.trim()
    )
      ? returnEvidence.expression.trim()
      : undefined;

  return {
    name,
    file,
    kind,
    declarationLine: getLine(
      sourceFile,
      node.getStart(sourceFile)
    ),
    parameters: getParameterNames(node),
    isAsync: hasModifier(
      node,
      ts.SyntaxKind.AsyncKeyword
    ),
    returnLine: returnEvidence.line,
    returnExpression: returnEvidence.expression,
    commentsPresent: detectComments(sourceFile),
    directlyExported,
    containingClass: containingClass
      ? getClassName(containingClass)
      : undefined,
    containingClassExported,
    dependencies: collectDependencies(
      body,
      node.parameters
    ),
    relatedDeclaration: returnedIdentifier
      ? findRelatedDeclaration(
          sourceFile,
          returnedIdentifier
        )
      : undefined,
  };
}

export function buildFunctionAnalysisAnswer(
  evidence: FunctionEvidence | null
): string {
  if (!evidence) {
    return "I could not find the requested function or method in the inspected file.";
  }

  const lines: string[] = [];

  lines.push(`## Function Analysis: ${evidence.name}`);
  lines.push("");
  lines.push(`- **File:** ${evidence.file}`);
  lines.push(`- **Type:** ${evidence.kind}`);
  lines.push(`- **Declaration line:** ${evidence.declarationLine}`);
  lines.push(
    `- **Parameters:** ${
      evidence.parameters.length
        ? evidence.parameters.join(", ")
        : "None"
    }`
  );
  lines.push(`- **Async:** ${evidence.isAsync ? "Yes" : "No"}`);

  if (evidence.containingClass) {
    lines.push(
      `- **Containing class:** ${evidence.containingClass}`
    );
    lines.push(
      `- **Class exported:** ${
        evidence.containingClassExported ? "Yes" : "No"
      }`
    );
  }

  lines.push(
    `- **Directly exported:** ${
      evidence.directlyExported ? "Yes" : "No"
    }`
  );

  lines.push(
    `- **Comments present in file:** ${
      evidence.commentsPresent ? "Yes" : "No"
    }`
  );

  lines.push("");

  lines.push("### Return Information");

  if (evidence.returnLine !== undefined) {
    lines.push(`- **Return line:** ${evidence.returnLine}`);
    lines.push(
      `- **Return expression:** \`${evidence.returnExpression ?? "Not available"}\``
    );
  } else {
    lines.push("- No explicit return statement was found.");
  }

  lines.push("");

  lines.push("### Dependencies");

  if (evidence.dependencies.length > 0) {
    for (const dependency of evidence.dependencies) {
      lines.push(`- ${dependency}`);
    }
  } else {
    lines.push("- No external dependencies detected.");
  }

  if (evidence.relatedDeclaration) {
    lines.push("");
    lines.push("### Related Declaration");
    lines.push("```javascript");
    lines.push(evidence.relatedDeclaration);
    lines.push("```");
  }

  lines.push("");
  lines.push(
    "*Analysis is based on AST structure. Dependency detection is static and does not perform full project-wide symbol resolution.*"
  );

  return lines.join("\n");
}
