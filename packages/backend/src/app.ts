import { zValidator } from "@hono/zod-validator";
import { NewPatientSchema } from "@app/shared";
import { Hono } from "hono";
import { db } from "./db/client.js";
import { patients } from "./db/schema.js";

const app = new Hono()
  .get("/api/health", (c) => c.json({ ok: true }))
  .get("/api/patients", (c) => c.json(db.select().from(patients).all()))
  .post("/api/patients", zValidator("json", NewPatientSchema), (c) => {
    const created = db
      .insert(patients)
      .values({ ...c.req.valid("json"), id: crypto.randomUUID() })
      .returning()
      .get();

    if (!created) {
      return c.json({ error: "Failed to create patient" }, 500);
    }

    return c.json(created, 201);
  });

export { app };
export type AppType = typeof app;
