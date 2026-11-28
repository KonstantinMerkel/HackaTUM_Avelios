import { seedAll } from "./seed.js";

/**
 * CLI: pnpm --filter @app/backend seed
 * Idempotent: already imported records and personas are reported as duplicates.
 */
const summary = await seedAll();

console.log(
  `Seeded records: ${summary.records.created} created, ${summary.records.duplicates} duplicates`,
);
console.log(
  `Seeded personas: ${summary.personas.created} created, ${summary.personas.duplicates} duplicates`,
);
