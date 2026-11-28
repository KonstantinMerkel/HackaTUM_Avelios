import type {
  ImportPdfResult,
  ImportPersonaResult,
  ImportRecordResult,
  ImportStats,
  NewMedicalRecord,
  NewPersona,
} from "@app/shared";

/**
 * Import pipeline. Owns PDF extraction, pseudonymisation and deduplication.
 * Every write goes through `contentHash` on the records/personas tables.
 *
 * Pseudonymise BEFORE parsing or storing: never persist names, addresses,
 * dates of birth, insurance numbers or other direct identifiers.
 */
export async function importPdf(
  buffer: Uint8Array,
  sourceName: string,
): Promise<ImportPdfResult> {
  throw new Error("importPdf is not implemented");
}

/**
 * Stores a record unless an equivalent one already exists. Returns the
 * existing id with status "duplicate" instead of inserting a second row.
 */
export async function importRecord(input: NewMedicalRecord): Promise<ImportRecordResult> {
  throw new Error("importRecord is not implemented");
}

/** Stores a persona unless an equivalent one already exists. */
export async function importPersona(input: NewPersona): Promise<ImportPersonaResult> {
  throw new Error("importPersona is not implemented");
}

/**
 * Replaces direct identifiers in free text with stable placeholders. Must be
 * deterministic enough that deduplication still works after pseudonymisation.
 */
export function pseudonymise(text: string): string {
  throw new Error("pseudonymise is not implemented");
}

/** Counts used by the import screen. */
export function getImportStats(): ImportStats {
  throw new Error("getImportStats is not implemented");
}
