import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { seedIfEmpty } from "./import/index.js";

const port = Number(process.env.PORT ?? 3000);

await seedIfEmpty();

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`backend listening on http://localhost:${info.port}`);
});
