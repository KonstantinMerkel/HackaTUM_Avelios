import {
  expectedDurationForComplexity,
  hardLimitForComplexity,
  isKnownTopic,
  ORGAN_SYSTEMS,
  type ImportPersonaResult,
  type ImportRecordResult,
  type ImportStats,
  type NewMedicalRecord,
  type NewPersona,
} from "@app/shared";
import { count, eq } from "drizzle-orm";
import { cleanInvestigations } from "./investigations-data.js";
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
    investigations: cleanInvestigations(record.investigations ?? []),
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

/** The cleaned, pseudonymised and age-shifted record exactly as it would be stored. */
function prepareRecord(input: NewMedicalRecord): { record: NewMedicalRecord; contentHash: string } {
  const pseudonymised = pseudonymiseRecord(cleanRecord(input));
  const offset = ageOffsetFromHash(recordContentHash(pseudonymised));
  const record = shiftRecordAge(pseudonymised, offset);

  return { record, contentHash: recordContentHash(record) };
}

/**
 * Copies investigations onto an already stored record that has none. The
 * content hash ignores investigations, so a backfilled dataset record still
 * finds its stored row. Returns true when a row was updated.
 */
export function fillStoredInvestigations(input: NewMedicalRecord): boolean {
  const { record, contentHash } = prepareRecord(input);

  if (record.investigations.length === 0) {
    return false;
  }

  const existing = db
    .select({ id: records.id, investigations: records.investigations })
    .from(records)
    .where(eq(records.contentHash, contentHash))
    .get();

  if (!existing || existing.investigations.length > 0) {
    return false;
  }

  db.update(records)
    .set({ investigations: record.investigations })
    .where(eq(records.id, existing.id))
    .run();

  return true;
}

/**
 * Stores a record unless an equivalent one already exists. Returns the
 * existing id with status "duplicate" instead of inserting a second row.
 * Age is shifted by a deterministic -2..+2 offset derived from the content.
 */
export async function importRecord(input: NewMedicalRecord): Promise<ImportRecordResult> {
  const { record, contentHash } = prepareRecord(input);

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

  warnAboutUnmappedTopics(id, record.topics);

  return { status: "created", recordId: id };
}

const SYSTEM_NAMES = new Set(ORGAN_SYSTEMS.map((system) => system.toLowerCase()));

/**
 * Topics outside the curated organ-system map still import and stay filterable
 * as detailed topics, but they add no system. Log them so the map can be
 * extended; a record with no mapped topic lands in the general system.
 */
function warnAboutUnmappedTopics(recordId: string, topics: string[]): void {
  const unknown = topics.filter(
    (topic) => !isKnownTopic(topic) && !SYSTEM_NAMES.has(topic.trim().toLowerCase()),
  );

  if (unknown.length > 0) {
    console.warn(
      `[import] record ${recordId}: topics without an organ system mapping: ${unknown.join(", ")}`,
    );
  }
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
