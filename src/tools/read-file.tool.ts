
import { z } from "zod";
import { readWorkspaceFile } from "../security/workspace";

const readFileSchema = z.object({
  path: z.string().min(1).max(500),
});

export const readFileTool = {
  name: "read_file",

  description:
    "Read the contents of a source code file inside the allowed workspace.",

  schema: readFileSchema,

  async execute(input: unknown) {
    const { path } = readFileSchema.parse(input);

    const content = await readWorkspaceFile(path);

    return {
      path,
      content,
      characters: content.length,
    };
  },
};
