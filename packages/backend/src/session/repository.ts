import type {
  EndReason,
  OrderedInvestigation,
  MedicalRecord,
  PatientDemeanour,
  Persona,
  Session,
  SessionMode,
  SessionStatus,
  Utterance,
} from "@app/shared";
import { and, asc, eq, lt, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { findInvestigation } from "@app/shared";
import {
  feedback,
  personas,
  records,
  sessionDrafts,
  sessionInvestigations,
  sessions,
  utterances,
} from "../db/schema.js";

type SessionRow = typeof sessions.$inferSelect;
type DraftRow = typeof sessionDrafts.$inferSelect;
type UtteranceRow = typeof utterances.$inferSelect;

export interface SessionDraftRecord {
  id: string;
  recordId: string;
  personaId: string;
  patientName: string;
  voice: string;
  concernsAttachment: string;
  hardLimitMinutes: number;
  createdAt: number;
}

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
    mood: (row.mood as PatientDemeanour | null) ?? null,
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
      mood: session.mood,
    })
    .run();
}

/** Deletes the session of a record/persona pair with its dependent rows. */
export function deleteSessionForPair(recordId: string, personaId: string): void {
  const row = db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.recordId, recordId), eq(sessions.personaId, personaId)))
    .get();

  if (!row) {
    return;
  }

  db.transaction((tx) => {
    tx.delete(utterances).where(eq(utterances.sessionId, row.id)).run();
    tx.delete(sessionInvestigations).where(eq(sessionInvestigations.sessionId, row.id)).run();
    tx.delete(feedback).where(eq(feedback.sessionId, row.id)).run();
    tx.delete(sessions).where(eq(sessions.id, row.id)).run();
  });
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

/** Stores the latest mood so later views and polls see the same face. */
export function setSessionMood(sessionId: string, mood: PatientDemeanour): void {
  db.update(sessions)
    .set({ mood })
    .where(eq(sessions.id, sessionId))
    .run();
}

export function findSessionRowByShareToken(token: string): SessionRow | undefined {
  return db.select().from(sessions).where(eq(sessions.shareToken, token)).get();
}

export function setShareToken(sessionId: string, shareToken: string): void {
  db.update(sessions).set({ shareToken }).where(eq(sessions.id, sessionId)).run();
}

export function findDraftRow(draftId: string): DraftRow | undefined {
  return db.select().from(sessionDrafts).where(eq(sessionDrafts.id, draftId)).get();
}

export function insertDraft(draft: SessionDraftRecord): void {
  db.insert(sessionDrafts)
    .values({
      id: draft.id,
      recordId: draft.recordId,
      personaId: draft.personaId,
      patientName: draft.patientName,
      voice: draft.voice,
      concernsAttachment: draft.concernsAttachment,
      hardLimitMinutes: draft.hardLimitMinutes,
      createdAt: draft.createdAt,
    })
    .run();
}

export function deleteDraft(draftId: string): void {
  db.delete(sessionDrafts).where(eq(sessionDrafts.id, draftId)).run();
}

export function deleteDraftsOlderThan(cutoffMs: number): void {
  db.delete(sessionDrafts).where(lt(sessionDrafts.createdAt, cutoffMs)).run();
}

type InvestigationRow = typeof sessionInvestigations.$inferSelect;

function rowToOrderedInvestigation(row: InvestigationRow): OrderedInvestigation {
  const test = findInvestigation(row.testId);

  return {
    id: row.id,
    testId: row.testId,
    name: test?.name ?? row.testId,
    group: test?.group ?? "lab",
    result: row.result,
    costMinutes: row.costMinutes,
    orderedAtMs: row.orderedAtMs,
  };
}

/** Ordered investigations of a session, oldest first. */
export function listSessionInvestigations(sessionId: string): OrderedInvestigation[] {
  return db
    .select()
    .from(sessionInvestigations)
    .where(eq(sessionInvestigations.sessionId, sessionId))
    .orderBy(asc(sessionInvestigations.orderedAtMs), sql`rowid`)
    .all()
    .map(rowToOrderedInvestigation);
}

export function insertSessionInvestigation(input: {
  id: string;
  sessionId: string;
  testId: string;
  result: string;
  costMinutes: number;
  orderedAtMs: number;
}): void {
  db.insert(sessionInvestigations).values(input).run();
}

/** Virtual minutes the ordered investigations add to the session clock. */
export function sessionPenaltyMinutes(sessionId: string): number {
  const row = db
    .select({ total: sql<number>`coalesce(sum(${sessionInvestigations.costMinutes}), 0)` })
    .from(sessionInvestigations)
    .where(eq(sessionInvestigations.sessionId, sessionId))
    .get();

  return Number(row?.total ?? 0);
}
