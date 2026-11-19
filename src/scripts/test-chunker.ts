
import { chunkCode } from "../retrieval/code-chunker";

const source = `
const users = [
  { id: 1, name: "Anurag" },
  { id: 2, name: "Rahul" }
];

function getUsers() {
  return users;
}

function addUser(user) {
  users.push(user);
}
`;

const chunks = chunkCode(source, "user.js");

console.log("================================");
console.log("   CODEPILOT IMPROVED CHUNKER");
console.log("================================");

console.log("Total chunks:", chunks.length);

for (const chunk of chunks) {
  console.log("\n-------------------------------");

  console.log("ID:", chunk.id);
  console.log("File:", chunk.filePath);
  console.log("Type:", chunk.type);
  console.log("Start line:", chunk.startLine);
  console.log("End line:", chunk.endLine);

  console.log("Content:\n", chunk.content);
}

console.log("\n================================");
