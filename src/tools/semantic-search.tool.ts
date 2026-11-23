import { z } from "zod";
import { searchRepository } from "../retrieval/repository-retrieval.service";

const schema = z.object({
  path: z.string().min(1).max(500),
  query: z.string().trim().min(1).max(5000),
});

export const semanticSearchTool = {
  name: "semantic_search",

  description:
    "Search the repository using semantic vector similarity. Returns relevant code chunks with file paths and line numbers. Read-only.",

  schema,

  execute: async (input: unknown) => {
    const validated = schema.parse(input);

    return searchRepository(
      validated.query,
      validated.path,
      5
    );
  },
};
