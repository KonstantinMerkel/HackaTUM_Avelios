import {
  expectedDurationForComplexity,
  hardLimitForComplexity,
  type ImportPersonaResult,
  type ImportRecordResult,
  type ImportStats,
  type NewMedicalRecord,
  type NewPersona,
} from "@app/shared";
import { count, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { personas, records, sessions } from "../db/schema.js";
import { ageOffsetFromHash, normaliseText, personaContentHash, recordContentHash } from "./hash.js";
import { pseudonymisePersona, pseudonymiseRecord, shiftRecordAge } from "./pseudonymise.js";

function cleanRecord(record: NewMedicalRecord): NewMedicalRecord {
  return {
    ...record,
    source: normaliseText(record.source),
    chiefComplaint: normaliseText(record.chiefComplaint),
    historyOfPresentIllness: normaliseText(record.historyOfPresentIllness),
    preExistingConditions: record.preExistingConditions.map(normaliseText).filter(Boolean),
    medication: record.medication.map(normaliseText).filter(Boolean),
    allergies: record.allergies.map(normaliseText).filter(Boolean),
    familyHistory: record.familyHistory.map(normaliseText).filter(Boolean),
    socialHistory: record.socialHistory.map(normaliseText).filter(Boolean),
    diagnosis: normaliseText(record.diagnosis),
    topics: record.topics.map(normaliseText).filter(Boolean),
    briefing: normaliseText(record.briefing),
    expectedDurationMinutes: expectedDurationForComplexity(record.complexity),
    hardLimitMinutes: hardLimitForComplexity(record.complexity),
    checklist: record.checklist.map((item, index) => ({
      id: normaliseText(item.id) || `checklist-${index + 1}`,
      category: normaliseText(item.category),
      finding: normaliseText(item.finding),
    })),
  };
}

function cleanPersona(persona: NewPersona): NewPersona {
  return {
    ...persona,
    personalityTraits: persona.personalityTraits.map(normaliseText).filter(Boolean),
    baselineEmotion: normaliseText(persona.baselineEmotion),
    speechStyle: normaliseText(persona.speechStyle),
    concerns: persona.concerns.map(normaliseText).filter(Boolean),
  };
}

/**
 * Stores a record unless an equivalent one already exists. Returns the
 * existing id with status "duplicate" instead of inserting a second row.
 * Age is shifted by a deterministic -2..+2 offset derived from the content.
 */
export async function importRecord(input: NewMedicalRecord): Promise<ImportRecordResult> {
  const pseudonymised = pseudonymiseRecord(cleanRecord(input));
  const offset = ageOffsetFromHash(recordContentHash(pseudonymised));
  const record = shiftRecordAge(pseudonymised, offset);
  const contentHash = recordContentHash(record);

  const existing = db
    .select({ id: records.id })
    .from(records)
    .where(eq(records.contentHash, contentHash))
    .get();

  if (existing) {
    return { status: "duplicate", recordId: existing.id };
  }

  const id = randomUUID();
  db.insert(records)
    .values({ id, contentHash, ...record })
    .run();

  return { status: "created", recordId: id };
}

/** Stores a persona unless an equivalent one already exists. */
export async function importPersona(input: NewPersona): Promise<ImportPersonaResult> {
  const persona = pseudonymisePersona(cleanPersona(input));
  const contentHash = personaContentHash(persona);

  const existing = db
    .select({ id: personas.id })
    .from(personas)
    .where(eq(personas.contentHash, contentHash))
    .get();

  if (existing) {
    return { status: "duplicate", personaId: existing.id };
  }

  const id = randomUUID();
  db.insert(personas)
    .values({ id, contentHash, ...persona })
    .run();

  return { status: "created", personaId: id };
}

/** Counts used by the import screen. */
export function getImportStats(): ImportStats {
  const countOf = (table: typeof records | typeof personas | typeof sessions): number =>
    db.select({ value: count() }).from(table).get()?.value ?? 0;

  return {
    records: countOf(records),
    personas: countOf(personas),
    sessions: countOf(sessions),
  };
}
