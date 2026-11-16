import { Router } from "express";
import { z } from "zod";
import { OllamaProvider } from "../providers/ollama.provider";

const router = Router();

const llm = new OllamaProvider();

const chatSchema = z.object({
  message: z.string().min(1).max(10000),
});

router.post("/chat", async (req, res) => {
  try {
    const parsed = chatSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid message",
      });
    }

    const result = await llm.chat([
      {
        role: "user",
        content: parsed.data.message,
      },
    ]);

    return res.json({
      success: true,
      data: result,
    });

  } catch (error) {
    console.error("LLM request failed:", error);

    return res.status(502).json({
      success: false,
      error: "AI provider request failed",
    });
  }
});

export default router;