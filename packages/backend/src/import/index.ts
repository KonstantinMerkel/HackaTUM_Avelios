import type { ImportPdfResult, NewMedicalRecord } from "@app/shared";
import { CaseImportError } from "./errors.js";
import { extractRecordWithLlm } from "./llm.js";
import { parseCaseFile } from "./parse.js";
import { withInvestigations } from "./investigations.js";
import { extractPdfText } from "./pdf.js";
import { pseudonymise } from "./pseudonymise.js";
import { importRecord } from "./store.js";

export { CaseImportError } from "./errors.js";
export { parseCaseFile } from "./parse.js";
export { extractPdfText } from "./pdf.js";
export {
  pseudonymise,
  pseudonymisePersona,
  pseudonymiseRecord,
  shiftRecordAge,
} from "./pseudonymise.js";
export { getImportStats, importPersona, importRecord } from "./store.js";
export { seedAll, seedIfEmpty, syncSeedInvestigations } from "./seed.js";
export type { SeedResult, SeedSummary } from "./seed.js";
export {
  ensureTestPersona,
  isTestMode,
  TEST_PERSONA,
  TEST_PERSONA_ID,
} from "./test-persona.js";
export {
  JsonPersonaAdapter,
  JsonRecordAdapter,
  SEED_SOURCE,
  seedPersonaAdapter,
  seedRecordAdapter,
} from "./adapters.js";
export type { DatasetAdapter, PersonaDatasetAdapter } from "./adapters.js";
export { extractRecordWithLlm, EXTRACTOR_SYSTEM_PROMPT } from "./llm.js";
export { mockExtractRecord, registerImportMockHandler } from "./mock.js";
export {
  cleanInvestigations,
  generateInvestigations,
  INVESTIGATIONS_SYSTEM_PROMPT,
  mockInvestigations,
  withInvestigations,
} from "./investigations.js";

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
  const text = pseudonymise(await extractPdfText(buffer));

  let record: NewMedicalRecord;

  try {
    record = parseCaseFile(text, { source: sourceName });
  } catch (error) {
    if (!(error instanceof CaseImportError)) {
      throw error;
    }

    // The fixed format did not match; let the extractor model salvage the case.
    record = await extractRecordWithLlm(text, sourceName);
  }

  return importRecord(await withInvestigations(record));
}
