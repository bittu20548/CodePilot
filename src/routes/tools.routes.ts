
import { Router } from "express";
import { executeTool } from "../tools/tool.registry";

const router = Router();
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

router.post("/list-files", async (req, res) => {
  try {
    const result = await executeTool(
      "list_files",
      req.body
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Tool execution failed",
    });
  }
});
router.post("/read-file", async (req, res) => {
  try {
    const result = await executeTool(
      "read_file",
      req.body
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Tool execution failed",
    });
  }
});

router.post("/search-code", async (req, res) => {
  try {
    const result = await executeTool(
      "search_code",
      req.body
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Tool execution failed",
    });
  }
});


export default router;
