import { NewMedicalRecordSchema, NewPersonaSchema } from "@app/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { CaseImportError, getImportStats, importPdf, importPersona, importRecord } from "../import/index.js";

/**
 * Maintainer-facing import API. There is no student UI for creating records or
 * personas; these endpoints feed the shipped database.
 */
export const importRoutes = new Hono()
  .get("/stats", (c) => c.json(getImportStats()))
  .post("/pdf", async (c) => {
    const body = await c.req.parseBody();
    const file = body.file;

    if (!(file instanceof File)) {
      return c.json({ error: "A multipart file field named 'file' is required" }, 400);
    }

    try {
      const result = await importPdf(new Uint8Array(await file.arrayBuffer()), file.name);
      return c.json(result, result.status === "created" ? 201 : 200);
    } catch (error) {
      if (error instanceof CaseImportError) {
        return c.json({ error: error.message }, 400);
      }

      throw error;
    }
  })
  .post("/records", zValidator("json", NewMedicalRecordSchema), async (c) => {
    const result = await importRecord(c.req.valid("json"));
    return c.json(result, result.status === "created" ? 201 : 200);
  })
  .post("/personas", zValidator("json", NewPersonaSchema), async (c) => {
    const result = await importPersona(c.req.valid("json"));
    return c.json(result, result.status === "created" ? 201 : 200);
  });
