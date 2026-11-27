import type { AppType } from "@app/backend/app";
import { hc } from "hono/client";

export const api = hc<AppType>("/");
