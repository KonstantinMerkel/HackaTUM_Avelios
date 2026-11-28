import { NewMedicalRecordSchema, NewPersonaSchema, type NewMedicalRecord, type NewPersona } from "@app/shared";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** A dataset that can feed the import pipeline, including future open datasets. */
export interface DatasetAdapter {
  readonly name: string;
  load(): AsyncIterable<NewMedicalRecord>;
}

/** Personas are shipped separately from the medical datasets. */
export interface PersonaDatasetAdapter {
  readonly name: string;
  load(): AsyncIterable<NewPersona>;
}

const SEED_DIRECTORY = new URL("../../seed/", import.meta.url);

function readJson(url: URL): unknown {
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8"));
}

function readRecords(url: URL): NewMedicalRecord[] {
  return z.array(NewMedicalRecordSchema).parse(readJson(url));
}

function readPersonas(url: URL): NewPersona[] {
  return z.array(NewPersonaSchema).parse(readJson(url));
}

/** Adapter for a JSON array of records, validated against the shared schema. */
export class JsonRecordAdapter implements DatasetAdapter {
  constructor(
    readonly name: string,
    private readonly url: URL,
  ) {}

  async *load(): AsyncIterable<NewMedicalRecord> {
    yield* readRecords(this.url);
  }
}

export class JsonPersonaAdapter implements PersonaDatasetAdapter {
  constructor(
    readonly name: string,
    private readonly url: URL,
  ) {}

  async *load(): AsyncIterable<NewPersona> {
    yield* readPersonas(this.url);
  }
}

export const SEED_SOURCE = "synthetic-seed-v1";

/** The bundled synthetic dataset committed under packages/backend/seed. */
export const seedRecordAdapter: DatasetAdapter = new JsonRecordAdapter(
  SEED_SOURCE,
  new URL("records.json", SEED_DIRECTORY),
);

export const seedPersonaAdapter: PersonaDatasetAdapter = new JsonPersonaAdapter(
  SEED_SOURCE,
  new URL("personas.json", SEED_DIRECTORY),
);
