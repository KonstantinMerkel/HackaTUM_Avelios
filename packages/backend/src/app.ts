import { Hono } from "hono";
import { dashboardRoutes } from "./routes/dashboard.js";
import { draftRoutes } from "./routes/draft.js";
import { feedbackRoutes } from "./routes/feedback.js";
import { importRoutes } from "./routes/import.js";
import { patientSetRoutes } from "./routes/patient-sets.js";
import { sessionRoutes } from "./routes/session.js";
import { shareRoutes } from "./routes/share.js";

const app = new Hono()
  .get("/api/health", (c) => c.json({ ok: true }))
  .route("/api/import", importRoutes)
  .route("/api/patient-sets", patientSetRoutes)
  .route("/api/drafts", draftRoutes)
  .route("/api/sessions", sessionRoutes)
  .route("/api/sessions", feedbackRoutes)
  .route("/api/shared", shareRoutes)
  .route("/api/dashboard", dashboardRoutes);

export { app };
export type AppType = typeof app;
