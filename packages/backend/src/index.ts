import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { syncEmbeddings } from "./embedding/index.js";
import { seedIfEmpty } from "./import/index.js";

const port = Number(process.env.PORT ?? 3000);

await seedIfEmpty();

try {
  const started = Date.now();
  const result = await syncEmbeddings({ reproject: true });
  console.log(
    `[embedding] ${result.model}: ${result.embedded.records} records, ${result.embedded.personas} personas embedded in ${Date.now() - started} ms`,
  );
} catch (error) {
  console.error("[embedding] initial sync failed; case selection falls back to scalar weights", error);
}

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`backend listening on http://localhost:${info.port}`);
});
