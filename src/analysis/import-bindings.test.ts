
import * as ts from "typescript";
import { extractImportBindings } from "./import-bindings";

const source = `
import { getAllUsers } from "./user";
import { getAllUsers as fetchUsers } from "./user";
import User from "./user-model";
import * as Helpers from "./helpers";
import type { UserType } from "./types";
`;

const sourceFile = ts.createSourceFile(
  "test.ts",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS
);

const bindings = extractImportBindings(sourceFile);

console.log(
  JSON.stringify(bindings, null, 2)
);

console.log("Total bindings:", bindings.length);
