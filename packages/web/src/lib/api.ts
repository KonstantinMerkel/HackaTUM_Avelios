import type { AppType } from "@app/backend/app";
import { hc } from "hono/client";

/** Typed client for every JSON route. The SSE stream uses ./sse.ts instead. */
export const api = hc<AppType>("/");

export type Api = typeof api;
