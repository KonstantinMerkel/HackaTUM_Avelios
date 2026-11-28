import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { importPdf } from "./index.js";

/**
 * CLI: pnpm --filter @app/backend import <file.pdf...>
 * Runs against DATABASE_URL, so it imports into the same database as the server.
 */
async function main(): Promise<void> {
  const files = process.argv.slice(2);

  if (files.length === 0) {
    console.error("Usage: pnpm --filter @app/backend import <file.pdf...>");
    process.exitCode = 1;
    return;
  }

  let failed = false;

  for (const file of files) {
    try {
      const buffer = await readFile(file);
      const result = await importPdf(new Uint8Array(buffer), basename(file));
      console.log(`${file}: ${result.status} (${result.recordId})`);
    } catch (error) {
      failed = true;
      console.error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (failed) {
    process.exitCode = 1;
  }
}

await main();
