import type { NewMedicalRecord, NewPersona } from "@app/shared";
import { createHash } from "node:crypto";

/** Collapses runs of whitespace so formatting differences do not affect hashes. */
export function normaliseText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalValue);
  }

  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};

    for (const key of Object.keys(source).sort()) {
      result[key] = canonicalValue(source[key]);
    }

    return result;
  }

  if (typeof value === "string") {
    return normaliseText(value);
  }

  return value;
}

/** Stable JSON serialisation: object keys sorted, strings whitespace-normalised. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value));
}

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Hash used for deduplication. `id` does not exist on new records and `source`
 * is excluded on purpose: the same case imported from two files is a duplicate.
 * `investigations` is excluded too, so backfilling them keeps the hash.
 */
export function recordContentHash(record: NewMedicalRecord): string {
  // Investigations are supplementary and may be backfilled later; they must not
  // turn an existing record into a "new" one.
  const { source: _source, investigations: _investigations, ...content } = record;
  return sha256(canonicalJson(content));
}

export function personaContentHash(persona: NewPersona): string {
  return sha256(canonicalJson(persona));
}

/** Deterministic -2..+2 age offset derived from the record hash. */
export function ageOffsetFromHash(hash: string): number {
  return (Number.parseInt(hash.slice(0, 4), 16) % 5) - 2;
}
