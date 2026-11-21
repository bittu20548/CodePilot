
import * as ts from "typescript";
import { extractExportSymbols } from "./export-symbols";

const source = `
export function getAllUsers() {}

export const users = [];

export { getAllUsers as fetchUsers };

export { findUser as lookupUser } from "./user-service";

export * from "./helpers";

export { default as User } from "./user-model";

export default class UserService {}
`;

const sourceFile = ts.createSourceFile(
  "test.ts",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS
);

const exportSymbols = extractExportSymbols(sourceFile);

console.log(
  JSON.stringify(exportSymbols, null, 2)

);

console.log("Total exports:", exportSymbols.length);