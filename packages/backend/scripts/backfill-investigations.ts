/**
 * Writes investigations into the bundled seed records.
 *
 * For every record in seed/records.json without investigations (or every
 * record with --force), asks the extractor model for the significant and
 * essential tests, validates them against the catalogue and writes the file
 * back in its existing layout, so the diff only shows the new entries. Review
 * the result before committing it. A running server copies the new entries
 * onto already seeded databases on its next start (syncSeedInvestigations).
 *
 * Usage, from the repo root:
 *   pnpm --filter @app/backend backfill:investigations [--force] [--limit N]
 *
 * Uses Groq when GROQ_API_KEY is set, otherwise the deterministic mock.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NewMedicalRecordSchema, type NewMedicalRecord } from "@app/shared";
import { z } from "zod";
import { generateInvestigations } from "../src/import/investigations.js";

const SEED_FILE = fileURLToPath(new URL("../seed/records.json", import.meta.url));
/** Groq's free tier allows 10 requests per minute; stay just under it. */
const INTERVAL_MS = Number(process.env.BACKFILL_INTERVAL_MS ?? 6500);
const RETRIES = 3;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (attempt >= RETRIES || !/429|rate limit/i.test(message)) {
        throw error;
      }

      console.warn(`[backfill] rate limited, retrying in 15 s`);
      await wait(15_000);
    }
  }
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const force = process.argv.includes("--force");
const limit = Number(argValue("--limit") ?? Number.POSITIVE_INFINITY);

function inline(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(inline).join(", ")}]`;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return `{ ${entries.map(([key, entry]) => `${JSON.stringify(key)}: ${inline(entry)}`).join(", ")} }`;
  }

  return JSON.stringify(value);
}

/** The seed file layout: one key per line, object arrays one entry per line. */
function format(records: Array<Record<string, unknown>>): string {
  const lines = ["["];

  records.forEach((record, recordIndex) => {
    lines.push("  {");
    const entries = Object.entries(record);

    entries.forEach(([key, value], index) => {
      const comma = index < entries.length - 1 ? "," : "";

      if (Array.isArray(value) && value.length > 0 && typeof value[0] === "object") {
        lines.push(`    ${JSON.stringify(key)}: [`);
        value.forEach((entry, entryIndex) => {
          lines.push(`      ${inline(entry)}${entryIndex < value.length - 1 ? "," : ""}`);
        });
        lines.push(`    ]${comma}`);
      } else {
        lines.push(`    ${JSON.stringify(key)}: ${inline(value)}${comma}`);
      }
    });

    lines.push(`  }${recordIndex < records.length - 1 ? "," : ""}`);
  });

  lines.push("]");
  return `${lines.join("\n")}\n`;
}

async function main(): Promise<void> {
  const raw = z.array(z.record(z.string(), z.unknown())).parse(JSON.parse(readFileSync(SEED_FILE, "utf8")));
  const pending = raw
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => force || !Array.isArray(record.investigations) || record.investigations.length === 0)
    .slice(0, limit);

  console.log(
    `[backfill] ${pending.length} of ${raw.length} records to fill (${process.env.GROQ_API_KEY && process.env.LLM_MOCK !== "1" ? "Groq" : "mock"})`,
  );

  let done = 0;
  let failed = 0;

  for (const [position, job] of pending.entries()) {
    if (position > 0) {
      await wait(INTERVAL_MS);
    }

    {
      const parsed: NewMedicalRecord = NewMedicalRecordSchema.parse({ ...job.record, investigations: [] });

      try {
        const investigations = await withRetry(() => generateInvestigations(parsed));
        raw[job.index] = { ...job.record, investigations };
        done += 1;
        console.log(
          `[backfill] ${done + failed}/${pending.length} ${parsed.diagnosis}: ${investigations.length} tests (${investigations.filter((entry) => entry.essential).length} essential)`,
        );
      } catch (error) {
        failed += 1;
        console.error(`[backfill] ${parsed.diagnosis} failed`, error instanceof Error ? error.message : error);
      }
    }
  }

  // Validate the whole file before writing so a broken entry never lands.
  z.array(NewMedicalRecordSchema).parse(raw);
  writeFileSync(SEED_FILE, format(raw));

  console.log(`[backfill] wrote ${SEED_FILE}: ${done} filled, ${failed} failed`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

await main();
