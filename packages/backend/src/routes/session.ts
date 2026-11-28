import {
  EndSessionRequestSchema,
  SendMessageRequestSchema,
  StartSessionRequestSchema,
} from "@app/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { SessionError } from "../session/errors.js";
import {
  endSession,
  getSession,
  getSessionDetail,
  sendStudentMessage,
  startSession,
  toSessionView,
} from "../session/index.js";

function respondWithSessionError(c: Context, error: unknown) {
  if (error instanceof SessionError) {
    return c.json({ error: error.message }, error.status);
  }

  console.error("[session] request failed", error);
  return c.json({ error: "Session request failed" }, 500);
}

export const sessionRoutes = new Hono()
  .post("/", zValidator("json", StartSessionRequestSchema), async (c) => {
    try {
      const { mode, patientSetId } = c.req.valid("json");
      const session = await startSession({ mode, ...(patientSetId ? { patientSetId } : {}) });
      return c.json(toSessionView(session), 201);
    } catch (error) {
      return respondWithSessionError(c, error);
    }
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
    const session = getSession(sessionId);

    if (!session) {
      return c.json({ error: "Session not found" }, 404);
    }

    if (session.status === "ended") {
      return c.json({ error: "Session has ended" }, 409);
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

        // A time-limit auto-end also closes the turn, so clients stop reading.
        if (error instanceof SessionError && error.code === "time_limit") {
          await stream.writeSSE({
            event: "done",
            data: JSON.stringify({ sessionId }),
          });
        }
      }
    });
  })
  .post("/:id/end", zValidator("json", EndSessionRequestSchema), (c) => {
    try {
      const { suspectedDiagnosis, nextSteps } = c.req.valid("json");
      return c.json(
        toSessionView(endSession(c.req.param("id"), "student", suspectedDiagnosis, nextSteps)),
      );
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  });
