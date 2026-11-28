import { Hono } from "hono";
import { evaluateSession, getFeedback } from "../evaluation/index.js";
import { getSession } from "../session/index.js";

/**
 * Feedback is produced on first read after a session ended, and is then served
 * from the persisted feedback row. An active session has no feedback yet.
 */
export const feedbackRoutes = new Hono().get("/:id/feedback", async (c) => {
  const sessionId = c.req.param("id");
  const session = getSession(sessionId);

  if (!session) {
    return c.json({ error: "Session not found" }, 404);
  }

  const existing = getFeedback(sessionId);

  if (existing) {
    return c.json(existing);
  }

  if (session.status !== "ended") {
    return c.json({ error: "Session is still active" }, 409);
  }

  return c.json(await evaluateSession(sessionId));
});
