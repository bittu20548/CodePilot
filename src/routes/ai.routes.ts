
import { Router } from "express";
import { logger } from "../lib/logger";
import { z } from "zod";
import { OllamaProvider } from "../providers/ollama.provider";
import { chatWithTimeout, LLMTimeoutError } from "../agent/agent.orchestrator";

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
  const parsed = chatSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: "Invalid request",
      details: parsed.error.issues,
    });
  }

  const { message, history } = parsed.data;
  const controller = new AbortController();

  const handleClose = () => {
    if (!res.writableEnded) {
      controller.abort(new Error("Client disconnected"));
    }
  };

  res.on("close", handleClose);

  try {
    const result = await chatWithTimeout(
      llm,
      [
        {
          role: "system",
          content: SYSTEM_PROMPT,
        },
        ...history,
        {
          role: "user",
          content: message,
        },
      ],
      180_000,
      { signal: controller.signal }
    );

    if (controller.signal.aborted || res.destroyed) return;

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    if (controller.signal.aborted && !(error instanceof LLMTimeoutError)) {
      return;
    }

    if (error instanceof LLMTimeoutError) {
      logger.warn(
        { event: "llm_request_timeout", timeoutMs: 180_000 },
        "LLM request timed out"
      );

      if (!res.destroyed) {
        return res.status(504).json({
          success: false,
          error: "AI request timed out",
        });
      }

      return;
    }

    logger.error(
      { event: "llm_request_failed", err: error },
      "LLM request failed"
    );

    if (!res.destroyed) {
      return res.status(502).json({
        success: false,
        error: "AI provider request failed",
      });
    }
  } finally {
    res.off("close", handleClose);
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
  const timeoutMs = 180_000;
  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(new LLMTimeoutError(timeoutMs));
  }, timeoutMs);

  const handleClose = () => {
    if (!res.writableEnded) {
      controller.abort(new Error("Client disconnected"));
    }
  };

  res.on("close", handleClose);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  try {
    for await (const token of llm.stream(messages, controller.signal)) {
      if (controller.signal.aborted || res.destroyed) break;

      res.write(
        `event: token\ndata: ${JSON.stringify({ content: token })}\n\n`
      );
    }

    if (timedOut && !res.destroyed) {
      res.write(
        `event: error\ndata: ${JSON.stringify({
          error: "AI request timed out",
        })}\n\n`
      );
    } else if (!controller.signal.aborted && !res.destroyed) {
      res.write(`event: done\ndata: {"done":true}\n\n`);
    }

    if (!res.destroyed) res.end();
  } catch (error) {
    if (timedOut && !res.destroyed) {
      logger.warn(
        { event: "llm_stream_timeout", timeoutMs },
        "LLM streaming request timed out"
      );

      res.write(
        `event: error\ndata: ${JSON.stringify({
          error: "AI request timed out",
        })}\n\n`
      );
      res.end();
    } else if (!controller.signal.aborted && !res.destroyed) {
      logger.error(
        { event: "llm_stream_failed", err: error },
        "LLM streaming failed"
      );

      res.write(
        `event: error\ndata: ${JSON.stringify({
          error: "AI streaming failed",
        })}\n\n`
      );
      res.end();
    }
  } finally {
    clearTimeout(timeout);
    res.off("close", handleClose);
  }
});

export default router;
