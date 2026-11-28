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
    nextSteps: row.nextSteps,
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
      nextSteps: session.nextSteps,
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
  nextSteps: string | null = null,
): void {
  db.update(sessions)
    .set({
      status: "ended",
      endedAt,
      endReason,
      suspectedDiagnosis,
      nextSteps,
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

export function setNextSteps(sessionId: string, nextSteps: string): void {
  db.update(sessions)
    .set({ nextSteps })
    .where(eq(sessions.id, sessionId))
    .run();
}
