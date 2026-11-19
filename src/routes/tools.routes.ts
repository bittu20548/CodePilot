
import { Router } from "express";
import { executeTool } from "../tools/tool.registry";

const router = Router();

// 1. Analyze project structure
router.post("/analyze-project", async (req, res) => {
  try {
    const result = await executeTool(
      "analyze_project",
      req.body
    );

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
          : "Project analysis failed",
    });
  }
});

// 2. Analyze dependencies
router.post("/analyze-dependencies", async (req, res) => {
  try {
    const result = await executeTool(
      "analyze_dependencies",
      req.body
    );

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
          : "Dependency analysis failed",
    });
  }
});

// 3. Analyze entry points
router.post("/analyze-entry-points", async (req, res) => {
  try {
    const result = await executeTool(
      "analyze_entry_points",
      req.body
    );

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
          : "Entry point analysis failed",
    });
  }
});

// 4. Analyze imports and exports
router.post("/analyze-imports-exports", async (req, res) => {
  try {
    const result = await executeTool(
      "analyze_imports_exports",
      req.body
    );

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
          : "Import/export analysis failed",
    });
  }
});

// 5. Analyze complete repository
router.post("/analyze-repository", async (req, res) => {
  try {
    const result = await executeTool(
      "analyze_repository",
      req.body
    );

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
          : "Repository analysis failed",
    });
  }
});

// 6. List files
router.post("/list-files", async (req, res) => {
  try {
    const result = await executeTool(
      "list_files",
      req.body
    );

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
          : "File listing failed",
    });
  }
});

// 7. Read file
router.post("/read-file", async (req, res) => {
  try {
    const result = await executeTool(
      "read_file",
      req.body
    );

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
          : "File reading failed",
    });
  }
});

// 8. Search code
router.post("/search-code", async (req, res) => {
  try {
    const result = await executeTool(
      "search_code",
      req.body
    );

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
          : "Code search failed",
    });
  }
});

export default router;
