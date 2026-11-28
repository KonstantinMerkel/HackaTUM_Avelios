import type {
  EndReason,
  Session,
  SessionDetail,
  SessionDevInfo,
  SessionMode,
  SessionView,
  Utterance,
} from "@app/shared";
import { evaluateSession } from "../evaluation/index.js";
import { getPatientSet, matchingRecordIds } from "../patient-sets/index.js";
import {
  getStudentProfile,
  selectNextPair,
  updateProfileAfterFeedback,
  type SelectedPair,
} from "../scheduler/index.js";
import { generateConcernsAttachment, patientNameFor, voiceFor } from "./details.js";
import { SessionError } from "./errors.js";
import {
  findPersona,
  findRecord,
  findSessionRow,
  insertSession,
  insertUtterance,
  listUtterances,
  markSessionEnded,
  rowToSession,
  setNextSteps,
  setSuspectedDiagnosis,
} from "./repository.js";
import { runPatientTurn } from "../runner/index.js";

export interface StartSessionInput {
  mode: SessionMode;
  /** Scopes the draw to one patient set. Absent means the whole library. */
  patientSetId?: string;
}

const MINUTE_MS = 60_000;

function getSession(sessionId: string): Session | undefined {
  const row = findSessionRow(sessionId);
  return row ? rowToSession(row) : undefined;
}

function noPairError(): SessionError {
  return new SessionError(
    "No unused record and persona pair is available. Import more records or personas to continue.",
    "no_pair",
    409,
  );
}

/**
 * Turns a patient set id into the records the scheduler may draw from. A set
 * that matches nothing fails here rather than inside the scheduler, so the
 * message can name the set.
 */
function resolveAllowedRecordIds(patientSetId?: string): Set<string> | undefined {
  if (patientSetId === undefined) {
    return undefined;
  }

  const set = getPatientSet(patientSetId);

  if (set === undefined) {
    throw new SessionError("Patient set not found", "not_found", 404);
  }

  const ids = matchingRecordIds(set.filter);

  if (ids.length === 0) {
    throw new SessionError(
      `The patient set "${set.name}" matches no records. Widen the set or pick another one.`,
      "no_pair",
      409,
    );
  }

  return new Set(ids);
}

/**
 * Asks the scheduler for an unused record/persona pair, optionally restricted
 * to a patient set. The scheduler never repeats a pair, because the
 * conversation would repeat.
 */
function resolvePair(patientSetId?: string): Promise<SelectedPair> {
  return selectNextPair(getStudentProfile(), resolveAllowedRecordIds(patientSetId));
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    String((error as { code: unknown }).code).startsWith("SQLITE_CONSTRAINT")
  );
}

async function createSession(
  sessionId: string,
  pair: SelectedPair,
  mode: SessionMode,
): Promise<Session> {
  const record = findRecord(pair.recordId);
  const persona = findPersona(pair.personaId);

  if (!record || !persona) {
    throw noPairError();
  }

  const concernsAttachment = await generateConcernsAttachment(record, persona);

  const session: Session = {
    id: sessionId,
    recordId: record.id,
    personaId: persona.id,
    patientName: patientNameFor(sessionId, record.sex),
    voice: voiceFor(record.sex, record.age),
    concernsAttachment,
    mode,
    status: "active",
    startedAt: Date.now(),
    endedAt: null,
    hardLimitMinutes: record.hardLimitMinutes,
    suspectedDiagnosis: null,
    nextSteps: null,
    endReason: null,
  };

  insertSession(session);

  return session;
}

/**
 * Starts a conversation. Selects a record/persona pair through the scheduler,
 * generates the per-session patient name, voice and concerns attachment, and
 * persists both the student's utterances and the patient's replies.
 */
export async function startSession(input: StartSessionInput = { mode: "text" }): Promise<Session> {
  const sessionId = crypto.randomUUID();
  const pair = await resolvePair(input.patientSetId);

  try {
    return await createSession(sessionId, pair, input.mode);
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
  }

  const retryPair = await resolvePair(input.patientSetId);

  return createSession(sessionId, retryPair, input.mode);
}

function runPostSessionPipeline(sessionId: string): void {
  void Promise.resolve()
    .then(() => evaluateSession(sessionId))
    .then((feedback) => {
      try {
        updateProfileAfterFeedback(feedback);
      } catch (error) {
        console.error("[session] scheduler update after feedback failed", error);
      }
    })
    .catch((error) => {
      console.error("[session] evaluation after session end failed", error);
    });
}

/**
 * Ends a session. A time-limit end is persisted with reason "time_limit";
 * the route uses reason "student" for an explicit end.
 */
export function endSession(
  sessionId: string,
  reason: EndReason,
  suspectedDiagnosis?: string,
  nextSteps?: string,
): Session {
  const session = getSession(sessionId);

  if (!session) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  if (session.status === "ended") {
    let changed = false;

    if (suspectedDiagnosis && !session.suspectedDiagnosis) {
      setSuspectedDiagnosis(sessionId, suspectedDiagnosis);
      changed = true;
    }

    if (nextSteps && !session.nextSteps) {
      setNextSteps(sessionId, nextSteps);
      changed = true;
    }

    return changed ? (getSession(sessionId) ?? session) : session;
  }

  markSessionEnded(
    sessionId,
    Date.now(),
    // An explicit end that happens after the hard limit is still a time-limit end.
    Date.now() - session.startedAt >= session.hardLimitMinutes * MINUTE_MS ? "time_limit" : reason,
    suspectedDiagnosis ?? session.suspectedDiagnosis,
    nextSteps ?? session.nextSteps,
  );

  const ended = getSession(sessionId);

  if (!ended) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  runPostSessionPipeline(sessionId);

  return ended;
}

export { getSession };

function autoEndExpired(session: Session): Session {
  if (session.status !== "active") {
    return session;
  }

  if (Date.now() - session.startedAt < session.hardLimitMinutes * MINUTE_MS) {
    return session;
  }

  return endSession(session.id, "time_limit");
}

/**
 * Maps the internal session to the student-visible view. Loads the record for
 * age, sex and briefing; never exposes diagnosis or checklist.
 */
export function toSessionView(session: Session): SessionView {
  const record = findRecord(session.recordId);

  if (!record) {
    throw new SessionError("The record for this session is no longer available", "unavailable", 500);
  }

  return {
    id: session.id,
    patientName: session.patientName,
    age: record.age,
    sex: record.sex,
    briefing: record.briefing,
    mode: session.mode,
    status: session.status,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    hardLimitMinutes: session.hardLimitMinutes,
  };
}

/** Session plus its transcript, in utterance order. */
export function getSessionDetail(sessionId: string): SessionDetail | undefined {
  const found = getSession(sessionId);

  if (!found) {
    return undefined;
  }

  const session = autoEndExpired(found);

  const dev = isDevMode() ? toSessionDevInfo(session) : undefined;

  return {
    session: toSessionView(session),
    utterances: listUtterances(sessionId),
    ...(dev ? { dev } : {}),
  };
}

/** Dev mode exposes hidden persona and record data; read per call so tests can toggle it. */
export function isDevMode(): boolean {
  return process.env.DEV_MODE === "1";
}

function toSessionDevInfo(session: Session): SessionDevInfo | undefined {
  const record = findRecord(session.recordId);
  const persona = findPersona(session.personaId);

  if (!record || !persona) {
    return undefined;
  }

  return {
    persona,
    voice: session.voice,
    concernsAttachment: session.concernsAttachment,
    record,
  };
}

/**
 * Persists the student utterance, runs the patient turn and streams the patient
 * reply token by token. The patient utterance is persisted once the stream ends,
 * with startMs/endMs relative to the session start.
 */
export async function* sendStudentMessage(
  sessionId: string,
  text: string,
): AsyncIterable<string> {
  const session = getSession(sessionId);

  if (!session) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  if (session.status === "ended") {
    throw new SessionError("Session has ended", "ended", 409);
  }

  if (Date.now() - session.startedAt >= session.hardLimitMinutes * MINUTE_MS) {
    endSession(sessionId, "time_limit");
    throw new SessionError(
      "The time limit has been reached, so the session has ended.",
      "time_limit",
      409,
    );
  }

  const record = findRecord(session.recordId);
  const persona = findPersona(session.personaId);

  if (!record || !persona) {
    throw new SessionError("The record or persona for this session is missing", "unavailable", 500);
  }

  const history = listUtterances(sessionId);
  const receivedAtMs = Math.max(0, Date.now() - session.startedAt);

  insertUtterance({
    id: crypto.randomUUID(),
    sessionId,
    speaker: "student",
    text,
    startMs: receivedAtMs,
    endMs: receivedAtMs,
  });

  const patientStartMs = Math.max(0, Date.now() - session.startedAt);
  let reply = "";

  for await (const token of runPatientTurn({
    record,
    persona,
    session,
    history,
    studentMessage: text,
  })) {
    reply += token;
    yield token;
  }

  const trimmed = reply.trim();

  if (!trimmed) {
    return;
  }

  const patientEndMs = Math.max(patientStartMs, Date.now() - session.startedAt);

  const patientUtterance: Utterance = {
    id: crypto.randomUUID(),
    sessionId,
    speaker: "patient",
    text: trimmed,
    startMs: patientStartMs,
    endMs: patientEndMs,
  };

  insertUtterance(patientUtterance);
}
