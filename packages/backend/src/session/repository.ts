import type {
  EndReason,
  MedicalRecord,
  Persona,
  Session,
  SessionMode,
  SessionStatus,
  Utterance,
} from "@app/shared";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { personas, records, sessions, utterances } from "../db/schema.js";
import type { SelectedPair } from "../scheduler/index.js";

type SessionRow = typeof sessions.$inferSelect;
type UtteranceRow = typeof utterances.$inferSelect;

export function rowToSession(row: SessionRow): Session {
  return {
    id: row.id,
    recordId: row.recordId,
    personaId: row.personaId,
    patientName: row.patientName,
    voice: row.voice,
    concernsAttachment: row.concernsAttachment,
    mode: row.mode as SessionMode,
    status: row.status as SessionStatus,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    hardLimitMinutes: row.hardLimitMinutes,
    suspectedDiagnosis: row.suspectedDiagnosis,
    endReason: row.endReason as EndReason | null,
  };
}

export function rowToUtterance(row: UtteranceRow): Utterance {
  return {
    id: row.id,
    sessionId: row.sessionId,
    speaker: row.speaker,
    text: row.text,
    startMs: row.startMs,
    endMs: row.endMs,
  };
}

export function findSessionRow(sessionId: string): SessionRow | undefined {
  return db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
}

export function findRecord(recordId: string): MedicalRecord | undefined {
  return db.select().from(records).where(eq(records.id, recordId)).get();
}

export function findPersona(personaId: string): Persona | undefined {
  return db.select().from(personas).where(eq(personas.id, personaId)).get();
}

export function isPairUsed(recordId: string, personaId: string): boolean {
  return listUsedPairs().has(pairKey(recordId, personaId));
}

function pairKey(recordId: string, personaId: string): string {
  return `${recordId}::${personaId}`;
}

export function listUsedPairs(): Set<string> {
  const rows = db
    .select({ recordId: sessions.recordId, personaId: sessions.personaId })
    .from(sessions)
    .all();

  return new Set(rows.map((row) => pairKey(row.recordId, row.personaId)));
}

/**
 * Deterministic fallback used while the scheduler is unavailable: the first
 * record/persona pair that has not been played yet.
 */
export function selectUnusedPair(): SelectedPair | undefined {
  const used = listUsedPairs();
  const recordRows = db.select({ id: records.id }).from(records).orderBy(asc(records.id)).all();
  const personaRows = db
    .select({ id: personas.id })
    .from(personas)
    .orderBy(asc(personas.id))
    .all();

  for (const record of recordRows) {
    for (const persona of personaRows) {
      if (!used.has(pairKey(record.id, persona.id))) {
        return { recordId: record.id, personaId: persona.id };
      }
    }
  }

  return undefined;
}

export function insertSession(session: Session): void {
  db.insert(sessions)
    .values({
      id: session.id,
      recordId: session.recordId,
      personaId: session.personaId,
      patientName: session.patientName,
      voice: session.voice,
      concernsAttachment: session.concernsAttachment,
      mode: session.mode,
      status: session.status,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      hardLimitMinutes: session.hardLimitMinutes,
      suspectedDiagnosis: session.suspectedDiagnosis,
      endReason: session.endReason,
    })
    .run();
}

export function listUtterances(sessionId: string): Utterance[] {
  return db
    .select()
    .from(utterances)
    .where(eq(utterances.sessionId, sessionId))
    .orderBy(asc(utterances.startMs), sql`rowid`)
    .all()
    .map(rowToUtterance);
}

export function insertUtterance(utterance: Utterance): void {
  db.insert(utterances)
    .values({
      id: utterance.id,
      sessionId: utterance.sessionId,
      speaker: utterance.speaker,
      text: utterance.text,
      startMs: utterance.startMs,
      endMs: utterance.endMs,
    })
    .run();
}

export function markSessionEnded(
  sessionId: string,
  endedAt: number,
  endReason: EndReason,
  suspectedDiagnosis: string | null,
): void {
  db.update(sessions)
    .set({
      status: "ended",
      endedAt,
      endReason,
      suspectedDiagnosis,
    })
    .where(eq(sessions.id, sessionId))
    .run();
}

export function setSuspectedDiagnosis(sessionId: string, suspectedDiagnosis: string): void {
  db.update(sessions)
    .set({ suspectedDiagnosis })
    .where(eq(sessions.id, sessionId))
    .run();
}
