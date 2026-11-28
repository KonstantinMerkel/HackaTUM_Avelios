import { Hono } from "hono";
import {
  evaluateSession,
  getFeedback,
  getSessionFeedbackStatus,
} from "../evaluation/index.js";

/**
 * Feedback is produced on first read after a session ended, and is then served
 * from the persisted feedback row. An active session has no feedback yet.
 */
export const feedbackRoutes = new Hono().get("/:id/feedback", async (c) => {
  const sessionId = c.req.param("id");
  const status = getSessionFeedbackStatus(sessionId);

  if (status === "missing") {
    return c.json({ error: "Session not found" }, 404);
  }

  const existing = getFeedback(sessionId);

  if (existing) {
    return c.json(existing);
  }

  if (status === "active") {
    return c.json({ error: "Session is still active" }, 409);
  }

  try {
    return c.json(await evaluateSession(sessionId));
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Evaluation failed" },
      500,
    );
  }
});
