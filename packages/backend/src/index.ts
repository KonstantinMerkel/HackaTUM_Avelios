import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { syncEmbeddings } from "./embedding/index.js";
import { ensureTestPersona, isTestMode, seedIfEmpty, syncSeedInvestigations } from "./import/index.js";

const port = Number(process.env.PORT ?? 3000);

await seedIfEmpty();

if (isTestMode()) {
  ensureTestPersona();
}

try {
  const updated = await syncSeedInvestigations();

  if (updated > 0) {
    console.log(`[import] added investigations to ${updated} stored seed records`);
  }
} catch (error) {
  console.error("[import] syncing seed investigations failed; those tests return fillers", error);
}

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
