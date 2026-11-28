import { Hono } from "hono";
import { evaluateSession, getFeedback } from "../evaluation/index.js";
import { getSharedSessionBase, isVoiceEvaluationPending } from "../session/index.js";

/**
 * Read-only feedback behind a share token. The token is the whole credential,
 * so an unknown one is a flat 404 that says nothing about which sessions exist.
 * The payload is self-contained: a viewer has no session id and never calls the
 * owner's session routes.
 *
 * Feedback is produced on first read here too, because a link can be opened
 * before the owner ever visited their own feedback page.
 */
export const shareRoutes = new Hono().get("/:token", async (c) => {
  const found = getSharedSessionBase(c.req.param("token"));

  if (!found) {
    return c.json({ error: "Shared session not found" }, 404);
  }

  const { sessionId, ...base } = found;
  const existing = getFeedback(sessionId);

  if (existing) {
    return c.json({ ...base, feedback: existing });
  }

  if (isVoiceEvaluationPending(sessionId)) {
    return c.json({ status: "pending" as const }, 202);
  }

  try {
    return c.json({ ...base, feedback: await evaluateSession(sessionId) });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Evaluation failed" },
      500,
    );
  }
});
