import { Router } from "express";
import { executeTool } from "../tools/tool.registry";

const router = Router();

const registerToolRoute = (
  route: string,
  toolName: string,
  errorMessage: string
) => {
  router.post(route, async (req, res) => {
    try {
      const result = await executeTool(toolName, req.body);

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      return res.status(400).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : errorMessage,
      });
    }
  });
};

registerToolRoute(
  "/analyze-project",
  "analyze_project",
  "Project analysis failed"
);

registerToolRoute(
  "/analyze-dependencies",
  "analyze_dependencies",
  "Dependency analysis failed"
);

registerToolRoute(
  "/analyze-entry-points",
  "analyze_entry_points",
  "Entry point analysis failed"
);

registerToolRoute(
  "/analyze-imports-exports",
  "analyze_imports_exports",
  "Import/export analysis failed"
);

registerToolRoute(
  "/analyze-repository",
  "analyze_repository",
  "Repository analysis failed"
);

registerToolRoute(
  "/list-files",
  "list_files",
  "File listing failed"
);

registerToolRoute(
  "/read-file",
  "read_file",
  "File reading failed"
);

registerToolRoute(
  "/search-code",
  "search_code",
  "Code search failed"
);

registerToolRoute(
  "/preview-file-edit",
  "preview_file_edit",
  "File edit preview failed"
);

registerToolRoute(
  "/apply-file-edit",
  "apply_file_edit",
  "File edit failed"
);
registerToolRoute(
  "/propose-file-edit",
  "propose_file_edit",
  "AI file edit proposal failed"
);
export default router;
