import { count } from "drizzle-orm";
import { db } from "../db/client.js";
import { records } from "../db/schema.js";
import {
  seedPersonaAdapter,
  seedRecordAdapter,
  type DatasetAdapter,
  type PersonaDatasetAdapter,
} from "./adapters.js";
import { fillStoredInvestigations, importPersona, importRecord } from "./store.js";

export interface SeedSummary {
  records: { created: number; duplicates: number };
  personas: { created: number; duplicates: number };
}

export interface SeedResult {
  seeded: boolean;
  summary: SeedSummary;
}

function emptySummary(): SeedSummary {
  return {
    records: { created: 0, duplicates: 0 },
    personas: { created: 0, duplicates: 0 },
  };
}

/**
 * Imports every record and persona from the given adapters. Idempotent: a
 * second run only reports duplicates because of the content hash.
 */
export async function seedAll(
  recordAdapters: DatasetAdapter[] = [seedRecordAdapter],
  personaAdapters: PersonaDatasetAdapter[] = [seedPersonaAdapter],
): Promise<SeedSummary> {
  const summary = emptySummary();

  const importRecords = async (adapter: DatasetAdapter): Promise<void> => {
    for await (const record of adapter.load()) {
      const result = await importRecord(record);
      summary.records[result.status === "created" ? "created" : "duplicates"] += 1;
    }
  };

  const importPersonas = async (adapter: PersonaDatasetAdapter): Promise<void> => {
    for await (const persona of adapter.load()) {
      const result = await importPersona(persona);
      summary.personas[result.status === "created" ? "created" : "duplicates"] += 1;
    }
  };

  for (const adapter of recordAdapters) {
    await importRecords(adapter);
  }

  for (const adapter of personaAdapters) {
    await importPersonas(adapter);
  }

  return summary;
}

/**
 * Seeds the bundled dataset only when the records table is empty. Called on
 * server start so a fresh database works without manual setup.
 */
export async function seedIfEmpty(): Promise<SeedResult> {
  const existing = db.select({ value: count() }).from(records).get()?.value ?? 0;

  if (existing > 0) {
    return { seeded: false, summary: emptySummary() };
  }

  return { seeded: true, summary: await seedAll() };
}

/**
 * Databases seeded before investigations existed hold the bundled records
 * without them. Copies the bundled investigations onto those rows; rows that
 * already have investigations are left alone. Returns the number updated.
 */
export async function syncSeedInvestigations(
  adapter: DatasetAdapter = seedRecordAdapter,
): Promise<number> {
  let updated = 0;

  for await (const record of adapter.load()) {
    if (fillStoredInvestigations(record)) {
      updated += 1;
    }
  }

  return updated;
}
