import { Hono } from "hono";
import { buildDashboard } from "../dashboard/index.js";
import { syncEmbeddings } from "../embedding/index.js";
import { getCaseMap } from "../scheduler/index.js";

export const dashboardRoutes = new Hono()
  .get("/", (c) => c.json(buildDashboard()))
  .get("/case-map", async (c) => {
    try {
      await syncEmbeddings();
    } catch (error) {
      console.error("[dashboard] embedding sync failed", error);
    }
    return c.json(getCaseMap());
  });
