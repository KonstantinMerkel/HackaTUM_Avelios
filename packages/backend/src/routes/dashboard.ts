import { Hono } from "hono";
import { buildDashboard } from "../dashboard/index.js";

export const dashboardRoutes = new Hono().get("/", (c) => c.json(buildDashboard()));
