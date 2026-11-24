
import { Router } from "express";
import { logger } from "../lib/logger";
import { z } from "zod";
import { OllamaProvider } from "../providers/ollama.provider";

const router = Router();
const llm = new OllamaProvider();

// Validate conversation messages
const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(10000),
});

// Validate incoming request
const chatSchema = z.object({
  message: z.string().min(1).max(10000),
  history: z.array(messageSchema).max(20).default([]),
});

// CodePilot's system instructions
const SYSTEM_PROMPT = `
You are CodePilot, an AI software engineering assistant.

Your responsibilities:
1. Help developers understand software engineering.
2. Analyze code and explain technical concepts.
3. Generate clean and maintainable code.
4. Identify potential bugs.
5. Suggest appropriate software architecture.

Rules:
- Give technically accurate answers.
- Explain important design decisions.
- Never claim that you executed code unless a tool actually did so.
- Ask for clarification when requirements are unclear.
- Prefer practical examples.
`;

router.post("/chat", async (req, res) => {
  try {
    const parsed = chatSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid request",
        details: parsed.error.issues,
      });
    }

    const { message, history } = parsed.data;

    const result = await llm.chat([
      {
        role: "system",
        content: SYSTEM_PROMPT,
      },
      ...history,
      {
        role: "user",
        content: message,
      },
    ]);

    return res.json({
      success: true,
      data: result,
    });

  } catch (error) {
    logger.error({ event: "llm_request_failed", err: error }, "LLM request failed");

    return res.status(502).json({
      success: false,
      error: "AI provider request failed",
    });
  }
});

router.post("/chat/stream", async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: "Invalid request",
    });
  }

  const { message, history } = parsed.data;

  const messages = [
    {
      role: "system" as const,
      content: SYSTEM_PROMPT,
    },
    ...history,
    {
      role: "user" as const,
      content: message,
    },
  ];

  const controller = new AbortController();

  res.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  res.flushHeaders();

  try {
    for await (const token of llm.stream(
      messages,
      controller.signal
    )) {
      if (controller.signal.aborted) break;

      res.write(
        `event: token\ndata: ${JSON.stringify({ content: token })}\n\n`
      );
    }

    if (!controller.signal.aborted) {
      res.write("event: done\ndata: {\"done\":true}\n\n");
    }

    res.end();

  } catch (error) {
    logger.error({ event: "llm_stream_failed", err: error }, "LLM streaming failed");

    if (!controller.signal.aborted && !res.destroyed) {
      res.write(
        `event: error\ndata: ${JSON.stringify({
          error: "AI streaming failed",
        })}\n\n`
      );

      res.end();
    }
  }
});


export default router;
