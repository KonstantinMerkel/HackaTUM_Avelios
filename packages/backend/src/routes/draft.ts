import { CreateDraftRequestSchema } from "@app/shared";
import { Hono } from "hono";
import { SessionError } from "../session/errors.js";
import { createDraft, getDraft } from "../session/index.js";

/**
 * Case drafts: choosing a case does not create a session. The student starts
 * the session from the draft with the chosen mode. The body is optional, so a
 * bodyless POST still selects from the whole library.
 */
export const draftRoutes = new Hono()
  .post("/", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = CreateDraftRequestSchema.safeParse(body ?? {});

    if (!parsed.success) {
      return c.json({ error: "patientSetId must be a non-empty string" }, 400);
    }

    try {
      return c.json(await createDraft(parsed.data), 201);
    } catch (error) {
      if (error instanceof SessionError) {
        return c.json({ error: error.message }, error.status);
      }

      console.error("[draft] creation failed", error);
      return c.json({ error: "The case draft could not be created" }, 500);
    }
  })
  .get("/:id", (c) => {
    const draft = getDraft(c.req.param("id"));

    if (!draft) {
      return c.json({ error: "Case draft not found" }, 404);
    }

    return c.json(draft);
  });
