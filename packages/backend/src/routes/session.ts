import {
  EndSessionRequestSchema,
  SendMessageRequestSchema,
  StartSessionRequestSchema,
} from "@app/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  endSession,
  getSession,
  getSessionDetail,
  sendStudentMessage,
  startSession,
  toSessionView,
} from "../session/index.js";

export const sessionRoutes = new Hono()
  .post("/", zValidator("json", StartSessionRequestSchema), (c) => {
    const session = startSession({ mode: c.req.valid("json").mode });
    return c.json(toSessionView(session), 201);
  })
  .get("/:id", (c) => {
    const detail = getSessionDetail(c.req.param("id"));

    if (!detail) {
      return c.json({ error: "Session not found" }, 404);
    }

    return c.json(detail);
  })
  .post("/:id/messages", zValidator("json", SendMessageRequestSchema), (c) => {
    const sessionId = c.req.param("id");

    if (!getSession(sessionId)) {
      return c.json({ error: "Session not found" }, 404);
    }

    const { text } = c.req.valid("json");

    return streamSSE(c, async (stream) => {
      try {
        for await (const token of sendStudentMessage(sessionId, text)) {
          await stream.writeSSE({
            event: "token",
            data: JSON.stringify({ token }),
          });
        }

        await stream.writeSSE({
          event: "done",
          data: JSON.stringify({ sessionId }),
        });
      } catch (error) {
        await stream.writeSSE({
          event: "error",
          data: JSON.stringify({
            message: error instanceof Error ? error.message : "Patient reply failed",
          }),
        });
      }
    });
  })
  .post("/:id/end", zValidator("json", EndSessionRequestSchema), (c) => {
    const sessionId = c.req.param("id");

    if (!getSession(sessionId)) {
      return c.json({ error: "Session not found" }, 404);
    }

    const { suspectedDiagnosis } = c.req.valid("json");
    return c.json(toSessionView(endSession(sessionId, "student", suspectedDiagnosis)));
  });
