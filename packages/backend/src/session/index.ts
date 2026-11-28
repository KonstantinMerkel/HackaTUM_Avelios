import {
  fillerResult,
  findInvestigation,
  type DraftView,
  type EndReason,
  type OrderedInvestigation,
  type PatientDemeanour,
  type Persona,
  type Session,
  type SessionDetail,
  type SessionDevInfo,
  type SessionReveal,
  type SessionMode,
  type SessionView,
  type Transcription,
  type Utterance,
} from "@app/shared";
import { randomBytes } from "node:crypto";
import { evaluateSession, getFeedback } from "../evaluation/index.js";
import { isTestMode } from "../import/index.js";
import { getLlm } from "../llm/index.js";
import { getPatientSet, matchingRecordIds } from "../patient-sets/index.js";
import {
  getRealtime,
  openAiVoiceFor,
  type PatientTranscriptEvent,
} from "../realtime/index.js";
import {
  getStudentProfile,
  selectNextPair,
  updateProfileAfterFeedback,
  type SelectedPair,
} from "../scheduler/index.js";
import { generateConcernsAttachment, patientNameFor, voiceFor } from "./details.js";
import { demeanourFromEmotion } from "./demeanour.js";
import { SessionError } from "./errors.js";
import { assessMoodDetailed, type MoodAssessment } from "./mood.js";
import {
  deleteDraft,
  deleteDraftsOlderThan,
  deleteSessionForPair,
  findDraftRow,
  findPersona,
  findRecord,
  findSessionRow,
  findSessionRowByShareToken,
  insertDraft,
  insertSession,
  insertSessionInvestigation,
  insertUtterance,
  listSessionInvestigations,
  listUtterances,
  markSessionEnded,
  rowToSession,
  sessionPenaltyMinutes,
  setNextSteps,
  setSessionMood,
  setShareToken,
  setSuspectedDiagnosis,
  type SessionDraftRecord,
} from "./repository.js";
import { buildVoiceInstructions, runPatientTurn } from "../runner/index.js";

export interface StartSessionInput {
  mode?: SessionMode;
  /** Scopes a direct draw to one patient set. Absent means the whole library. */
  patientSetId?: string;
  /** Starts from a case draft created by POST /api/drafts. */
  draftId?: string;
}

export interface CreateDraftInput {
  /** Scopes the draw to one patient set. Absent means the whole library. */
  patientSetId?: string;
  /**
   * Starts from an explicit record/persona pair instead of a scheduler draw.
   * Used by the backend conversation driver and the `converse` script, never by
   * the HTTP route. The scheduler's no-repeat rule still applies at start.
   */
  pair?: { recordId: string; personaId: string };
}

const MINUTE_MS = 60_000;
const DRAFT_TTL_MS = 24 * 60 * 60_000;
const DEFAULT_VOICE_EVALUATION_TIMEOUT_MS = 60_000;

export interface VoiceAudioInput {
  audio: Uint8Array;
  filename: string;
  mimeType: string;
  /** Browser-measured ms between the call start and the recording start. */
  offsetMs: number;
}

interface VoiceCallState {
  controller: AbortController;
  /** Hard-limit timer; it outlives a call that closed remotely. */
  timer: ReturnType<typeof setTimeout>;
  /** Milliseconds between the session start and the call start. */
  callStartedMs: number;
  call: { callId: string } | undefined;
}

let voiceEvaluationTimeoutMs = DEFAULT_VOICE_EVALUATION_TIMEOUT_MS;

/**
 * In-memory voice state. Call ids, controllers, timers and the call-start
 * offset are not persisted: after a restart there is no active call, and the
 * fallback is to evaluate on the next feedback or session read.
 */
const voiceCalls = new Map<string, VoiceCallState>();
const voicePendingEvaluation = new Map<string, ReturnType<typeof setTimeout>>();
const voiceEvaluationRunning = new Set<string>();
const pipelineStarted = new Set<string>();
const voiceAudioUploads = new Set<string>();
const voiceAudioComplete = new Set<string>();

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === "object" && timer !== null && "unref" in timer) {
    (timer as { unref(): void }).unref();
  }
}

/**
 * How long a voice session waits for the student's audio upload before it is
 * evaluated with whatever transcript exists. Intended for tests; production
 * uses the 60 s default.
 */
export function setVoiceEvaluationTimeoutMs(ms: number): void {
  voiceEvaluationTimeoutMs = ms;
}

/**
 * Clears in-memory voice state without touching the database: call timers and
 * controllers, pending evaluations and the deduplication sets. Tests use it
 * between cases; a server restart has the same effect.
 */
export function resetVoiceRuntime(): void {
  const states = [...voiceCalls.values()];
  voiceCalls.clear();

  for (const state of states) {
    clearTimeout(state.timer);

    if (!state.controller.signal.aborted) {
      state.controller.abort();
    }
  }

  for (const timer of voicePendingEvaluation.values()) {
    clearTimeout(timer);
  }

  voicePendingEvaluation.clear();
  voiceEvaluationRunning.clear();
  pipelineStarted.clear();
  voiceAudioUploads.clear();
  voiceAudioComplete.clear();
}


function getSession(sessionId: string): Session | undefined {
  const row = findSessionRow(sessionId);
  return row ? rowToSession(row) : undefined;
}

/**
 * The session clock: real time since the start plus the virtual minutes of
 * ordered investigations. The hard limit and the scored duration use it.
 */
export function sessionClockMs(session: Session, now = Date.now()): number {
  return Math.max(0, now - session.startedAt) + sessionPenaltyMinutes(session.id) * MINUTE_MS;
}

function hardLimitReached(session: Session, now = Date.now()): boolean {
  return sessionClockMs(session, now) >= session.hardLimitMinutes * MINUTE_MS;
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

/** Explicit pair for the conversation driver; the ids must exist. */
function resolveExplicitPair(pair: { recordId: string; personaId: string }): SelectedPair {
  const record = findRecord(pair.recordId);

  if (!record) {
    throw new SessionError("Record not found", "not_found", 404);
  }

  const persona = findPersona(pair.personaId);

  if (!persona) {
    throw new SessionError("Persona not found", "not_found", 404);
  }

  return { recordId: record.id, personaId: persona.id };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    String((error as { code: unknown }).code).startsWith("SQLITE_CONSTRAINT")
  );
}

/** TEST=1 repeats played cases, so the earlier session of the pair is replaced. */
function storeSession(session: Session): void {
  if (isTestMode()) {
    deleteSessionForPair(session.recordId, session.personaId);
  }

  insertSession(session);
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
    mood: null,
  };

  storeSession(session);

  return session;
}

/**
 * Builds a draft with the same per-session details session creation would use,
 * so the briefing shown before Begin equals the session that is created.
 */
async function buildDraftRecord(
  draftId: string,
  pair: SelectedPair,
): Promise<SessionDraftRecord> {
  const record = findRecord(pair.recordId);
  const persona = findPersona(pair.personaId);

  if (!record || !persona) {
    throw noPairError();
  }

  const concernsAttachment = await generateConcernsAttachment(record, persona);

  return {
    id: draftId,
    recordId: record.id,
    personaId: persona.id,
    patientName: patientNameFor(draftId, record.sex),
    voice: voiceFor(record.sex, record.age),
    concernsAttachment,
    hardLimitMinutes: record.hardLimitMinutes,
    createdAt: Date.now(),
  };
}

/**
 * Selects a record/persona pair for a case that has not started yet. Drafts do
 * not reserve the pair: an abandoned draft's pair may be drawn again. A
 * patient set narrows the draw the same way it does for a session.
 */
export async function createDraft(input: CreateDraftInput = {}): Promise<DraftView> {
  deleteDraftsOlderThan(Date.now() - DRAFT_TTL_MS);

  const draftId = crypto.randomUUID();
  const pair = input.pair
    ? resolveExplicitPair(input.pair)
    : await resolvePair(input.patientSetId);
  const draft = await buildDraftRecord(draftId, pair);

  insertDraft(draft);
  const view = getDraft(draftId);

  if (!view) {
    throw new SessionError("The case draft could not be created", "unavailable", 500);
  }

  return view;
}

/** Student-visible draft briefing; never exposes the diagnosis or checklist. */
export function getDraft(draftId: string): DraftView | undefined {
  const draft = findDraftRow(draftId);

  if (!draft) {
    return undefined;
  }

  const record = findRecord(draft.recordId);

  if (!record) {
    return undefined;
  }

  const persona = findPersona(draft.personaId);
  const dev = isDevMode() ? toDevInfo(draft) : undefined;

  return {
    id: draft.id,
    patientName: draft.patientName,
    age: record.age,
    sex: record.sex,
    briefing: record.briefing,
    hardLimitMinutes: draft.hardLimitMinutes,
    demeanour: persona ? demeanourFromEmotion(persona.baselineEmotion) : "neutral",
    ...(dev ? { dev } : {}),
  };
}

/**
 * Creates the session from a draft. The session clock starts here, so reading
 * the briefing no longer consumes the hard limit or the scored duration.
 */
function createSessionFromDraft(
  sessionId: string,
  draftId: string,
  mode: SessionMode,
): Session {
  const draft = findDraftRow(draftId);

  if (!draft) {
    throw new SessionError(
      "The case draft was not found. Start a new case.",
      "not_found",
      404,
    );
  }

  const record = findRecord(draft.recordId);
  const persona = findPersona(draft.personaId);

  if (!record || !persona) {
    deleteDraft(draftId);
    throw new SessionError(
      "The case for this draft is no longer available. Start a new case.",
      "unavailable",
      409,
    );
  }

  const session: Session = {
    id: sessionId,
    recordId: draft.recordId,
    personaId: draft.personaId,
    patientName: draft.patientName,
    voice: draft.voice,
    concernsAttachment: draft.concernsAttachment,
    mode,
    status: "active",
    startedAt: Date.now(),
    endedAt: null,
    // The briefing showed this limit, so the session keeps it.
    hardLimitMinutes: draft.hardLimitMinutes,
    suspectedDiagnosis: null,
    nextSteps: null,
    endReason: null,
    mood: null,
  };

  try {
    storeSession(session);
  } catch (error) {
    if (isUniqueViolation(error)) {
      deleteDraft(draftId);
      throw new SessionError(
        "This record and persona pair has already been played. Start a new case.",
        "no_pair",
        409,
      );
    }

    throw error;
  }

  deleteDraft(draftId);
  return session;
}

/**
 * Starts a conversation, either directly from the scheduler or from a case
 * draft. Drafts carry the generated patient details, and the session clock
 * starts at creation (Begin conversation).
 */
export async function startSession(input: StartSessionInput = {}): Promise<Session> {
  const mode = input.mode ?? "text";
  const sessionId = crypto.randomUUID();

  if (input.draftId) {
    return createSessionFromDraft(sessionId, input.draftId, mode);
  }

  const pair = await resolvePair(input.patientSetId);

  try {
    return await createSession(sessionId, pair, mode);
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
  }

  const retryPair = await resolvePair(input.patientSetId);

  return createSession(sessionId, retryPair, mode);
}

/**
 * True while a voice session's feedback is waiting for its audio upload or for
 * a pipeline that already started. Text sessions are never pending.
 */
export function isVoiceEvaluationPending(sessionId: string): boolean {
  return voicePendingEvaluation.has(sessionId) || voiceEvaluationRunning.has(sessionId);
}

function runPostSessionPipeline(sessionId: string, mode: SessionMode): void {
  if (pipelineStarted.has(sessionId)) {
    return;
  }

  pipelineStarted.add(sessionId);

  if (mode === "voice") {
    voiceEvaluationRunning.add(sessionId);
  }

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
    })
    .finally(() => {
      voiceEvaluationRunning.delete(sessionId);
    });
}

/** Waits for the student audio upload, then evaluates with what exists. */
function deferVoiceEvaluation(sessionId: string): void {
  if (voicePendingEvaluation.has(sessionId) || pipelineStarted.has(sessionId)) {
    return;
  }

  const timer = setTimeout(() => {
    voicePendingEvaluation.delete(sessionId);
    runPostSessionPipeline(sessionId, "voice");
  }, voiceEvaluationTimeoutMs);

  unrefTimer(timer);
  voicePendingEvaluation.set(sessionId, timer);
}

/** Evaluation after the audio arrived (or the session was ended with it). */
function triggerVoiceEvaluation(sessionId: string): void {
  const timer = voicePendingEvaluation.get(sessionId);

  if (timer !== undefined) {
    clearTimeout(timer);
    voicePendingEvaluation.delete(sessionId);
  }

  runPostSessionPipeline(sessionId, "voice");
}

function stopVoiceCall(sessionId: string): void {
  const state = voiceCalls.get(sessionId);

  if (!state) {
    return;
  }

  voiceCalls.delete(sessionId);
  clearTimeout(state.timer);

  if (!state.controller.signal.aborted) {
    state.controller.abort();
  }
}

function armHardLimitTimer(sessionId: string, session: Session): ReturnType<typeof setTimeout> {
  const remainingMs = Math.max(0, session.hardLimitMinutes * MINUTE_MS - sessionClockMs(session));

  const timer = setTimeout(() => {
    try {
      endSession(sessionId, "time_limit");
    } catch (error) {
      console.error("[session] time-limit end of a voice session failed", error);
    }
  }, remainingMs);

  unrefTimer(timer);
  return timer;
}

/**
 * Re-assesses the patient's face after a new visible patient turn. Runs in the
 * background: the realtime callback must never wait for a decision provider.
 */
function refreshMoodAfterPatientTurn(session: Session): void {
  const persona = findPersona(session.personaId);
  const record = findRecord(session.recordId);

  if (!persona || !record) {
    return;
  }

  const current = getSession(session.id) ?? session;

  void startMoodAssessment(
    current,
    persona,
    record.briefing,
    listUtterances(session.id),
  ).catch((error) => {
    console.error(`[session] voice mood assessment for ${session.id} failed`, error);
  });
}

function persistPatientTranscript(session: Session, event: PatientTranscriptEvent): void {
  const text = event.text.trim();

  if (!text) {
    return;
  }

  const startMs = Math.max(0, Math.round(event.startedAtMs - session.startedAt));
  const endMs = Math.max(startMs, Math.round(event.endedAtMs - session.startedAt));

  insertUtterance({
    id: crypto.randomUUID(),
    sessionId: session.id,
    speaker: "patient",
    text,
    startMs,
    endMs,
  });

  refreshMoodAfterPatientTurn(session);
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
    hardLimitReached(session) ? "time_limit" : reason,
    suspectedDiagnosis ?? session.suspectedDiagnosis,
    nextSteps ?? session.nextSteps,
  );

  const ended = getSession(sessionId);

  if (!ended) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  stopVoiceCall(sessionId);

  if (ended.mode === "voice") {
    if (voiceAudioComplete.has(sessionId)) {
      triggerVoiceEvaluation(sessionId);
    } else {
      deferVoiceEvaluation(sessionId);
    }
  } else {
    runPostSessionPipeline(sessionId, "text");
  }

  return ended;
}

export { getSession };

function autoEndExpired(session: Session): Session {
  if (session.status !== "active") {
    return session;
  }

  if (!hardLimitReached(session)) {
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

  const persona = findPersona(session.personaId);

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
    demeanour:
      session.mood ??
      (persona ? demeanourFromEmotion(persona.baselineEmotion) : "neutral"),
    penaltyMinutes: sessionPenaltyMinutes(session.id),
  };
}

/** Session plus its transcript, in utterance order. */
export function getSessionDetail(sessionId: string): SessionDetail | undefined {
  const found = getSession(sessionId);

  if (!found) {
    return undefined;
  }

  const session = autoEndExpired(found);

  resumeVoiceEvaluation(session);

  const dev = isDevMode() ? toDevInfo(session) : undefined;

  return {
    session: toSessionView(session),
    utterances: listUtterances(sessionId),
    investigations: listSessionInvestigations(sessionId),
    ...(dev ? { dev } : {}),
  };
}

/**
 * The full case and persona behind an ended session, for the feedback reveal.
 * An active session is a 409 so the reveal cannot be used to peek mid-case.
 */
export function getSessionReveal(sessionId: string): SessionReveal {
  const found = getSession(sessionId);

  if (!found) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  const session = autoEndExpired(found);

  if (session.status !== "ended") {
    throw new SessionError("The case is revealed once the session has ended.", "active", 409);
  }

  const record = findRecord(session.recordId);
  const persona = findPersona(session.personaId);

  if (!record || !persona) {
    throw new SessionError("The case for this session is no longer available", "unavailable", 500);
  }

  const { checklist: _checklist, ...revealed } = record;

  return { record: revealed, persona, concernsAttachment: session.concernsAttachment };
}

/**
 * Mints the share token for a finished session, or returns the one it already
 * has. Sharing is idempotent so a second click hands out the same link rather
 * than invalidating the one already sent. An unfinished session has nothing to
 * share, and the token is the only credential: anyone holding it may read this
 * session's feedback.
 */
export function shareSession(sessionId: string): string {
  const found = getSession(sessionId);

  if (!found) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  const session = autoEndExpired(found);

  if (session.status !== "ended") {
    throw new SessionError("A session can be shared once it has ended.", "active", 409);
  }

  const row = findSessionRow(sessionId);

  if (row?.shareToken) {
    return row.shareToken;
  }

  const token = randomBytes(16).toString("base64url");

  setShareToken(sessionId, token);

  return token;
}

/**
 * Everything a shared link shows, without the feedback: the caller adds that,
 * because producing it on first read is the feedback route's job. Returns
 * undefined for an unknown token so the route can 404 without leaking whether
 * any session exists. Dev info is never included; a shared link is not a dev
 * surface.
 */
export function getSharedSessionBase(token: string):
  | { sessionId: string; session: SessionView; utterances: Utterance[]; reveal: SessionReveal }
  | undefined {
  const row = findSessionRowByShareToken(token);

  if (!row) {
    return undefined;
  }

  const session = autoEndExpired(rowToSession(row));

  // Only an ended session can hold a token, so this is defensive: treat the
  // impossible state as a missing link rather than letting the reveal throw.
  if (session.status !== "ended") {
    return undefined;
  }

  return {
    sessionId: session.id,
    session: toSessionView(session),
    utterances: listUtterances(session.id),
    reveal: getSessionReveal(session.id),
  };
}

/** Dev mode exposes hidden persona and record data; read per call so tests can toggle it. */
export function isDevMode(): boolean {
  return process.env.DEV_MODE === "1";
}

function toDevInfo(source: {
  recordId: string;
  personaId: string;
  voice: string;
  concernsAttachment: string;
}): SessionDevInfo | undefined {
  const record = findRecord(source.recordId);
  const persona = findPersona(source.personaId);

  if (!record || !persona) {
    return undefined;
  }

  return {
    persona,
    voice: source.voice,
    concernsAttachment: source.concernsAttachment,
    record,
  };
}

/**
 * A voice session may have ended in a previous process, or its deferred
 * evaluation may have been lost. Reading it starts the pipeline once when no
 * feedback exists and no audio upload is still awaited.
 */
function resumeVoiceEvaluation(session: Session): void {
  if (session.mode !== "voice" || session.status !== "ended") {
    return;
  }

  if (getFeedback(session.id) || isVoiceEvaluationPending(session.id)) {
    return;
  }

  runPostSessionPipeline(session.id, "voice");
}

/** One event of a student turn: reply text or a mood update. */
export type StudentTurnEvent =
  | { type: "token"; token: string }
  | { type: "mood"; mood: PatientDemeanour };

/** How long the reply waits for a mood before `done` is sent anyway. */
const MOOD_DONE_WAIT_MS = 2_500;

/**
 * Per-session sequence of mood assessments. Assessment runs concurrently, so a
 * slow one must never overwrite a newer result; only the latest started may
 * persist (and, in text mode, be emitted).
 */
const moodAssessmentSequence = new Map<string, number>();

const MOOD_TRACE_LIMIT = 50;
const MOOD_TRACE_SESSION_LIMIT = 200;

/** Latest assessments per session, oldest first. Inspected by tests and the driver. */
const moodTraces = new Map<string, MoodAssessment[]>();

/**
 * The mood assessments kept for one session, oldest first, at most the last
 * 50. An empty array means no assessment ran in this process. In-memory only:
 * a restart clears the trace, just like the voice call state.
 */
export function getMoodTrace(sessionId: string): MoodAssessment[] {
  return [...(moodTraces.get(sessionId) ?? [])];
}

function recordMoodAssessment(sessionId: string, assessment: MoodAssessment): void {
  const entries = moodTraces.get(sessionId) ?? [];

  entries.push(assessment);
  moodTraces.delete(sessionId);
  moodTraces.set(sessionId, entries.slice(-MOOD_TRACE_LIMIT));

  if (moodTraces.size > MOOD_TRACE_SESSION_LIMIT) {
    const oldest = moodTraces.keys().next().value;

    if (oldest !== undefined) {
      moodTraces.delete(oldest);
    }
  }

  const confidence =
    assessment.confidence === undefined ? "n/a" : assessment.confidence.toFixed(2);
  const score = assessment.score === undefined ? "n/a" : assessment.score.toFixed(2);
  const error = assessment.error ? ` error=${assessment.error.replace(/\s+/g, " ")}` : "";

  console.info(
    `[session] mood ${sessionId}: ${assessment.previousMood} -> ${assessment.mood} ` +
      `(${assessment.provider}, choice=${assessment.rawChoice ?? "none"}, confidence=${confidence}, score=${score}, ` +
      `outcome=${assessment.outcome}, ${assessment.latencyMs}ms, context=${assessment.contextLines})${error}`,
  );
}

function nextMoodAssessmentSequence(sessionId: string): number {
  const next = (moodAssessmentSequence.get(sessionId) ?? 0) + 1;
  moodAssessmentSequence.set(sessionId, next);

  if (moodAssessmentSequence.size > MOOD_TRACE_SESSION_LIMIT) {
    const oldest = moodAssessmentSequence.keys().next().value;

    if (oldest !== undefined && oldest !== sessionId) {
      moodAssessmentSequence.delete(oldest);
    }
  }

  return next;
}

function isLatestMoodAssessment(sessionId: string, sequence: number): boolean {
  return moodAssessmentSequence.get(sessionId) === sequence;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    unrefTimer(timer);
  });
}

/**
 * Starts the mood assessment and persists the result when it arrives. The
 * returned promise never rejects, so a slow or failing provider can never
 * break the reply or the voice call.
 */
function startMoodAssessment(
  session: Session,
  persona: Persona | null,
  briefing: string,
  utterances: Utterance[],
): Promise<PatientDemeanour | null> {
  const sequence = nextMoodAssessmentSequence(session.id);
  const previousMood =
    session.mood ?? (persona ? demeanourFromEmotion(persona.baselineEmotion) : "neutral");

  return assessMoodDetailed({ persona, briefing, previousMood, utterances }).then((assessment) => {
    recordMoodAssessment(session.id, assessment);

    if (!isLatestMoodAssessment(session.id, sequence)) {
      console.info(
        `[session] dropping stale mood "${assessment.mood}" for ${session.id} (sequence ${sequence})`,
      );
      return null;
    }

    try {
      setSessionMood(session.id, assessment.mood);
    } catch (error) {
      console.error(`[session] storing the mood for ${session.id} failed`, error);
    }

    return assessment.mood;
  });
}

/**
 * Persists the student utterance, runs the patient turn and streams the patient
 * reply token by token. A mood assessment runs concurrently with the reply and
 * is yielded as soon as it resolves, so the face can react to bad news while
 * the patient is still answering. The patient utterance is persisted once the
 * stream ends, with startMs/endMs relative to the session start.
 */
export async function* sendStudentMessage(
  sessionId: string,
  text: string,
): AsyncIterable<StudentTurnEvent> {
  const session = getSession(sessionId);

  if (!session) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  if (session.status === "ended") {
    throw new SessionError("Session has ended", "ended", 409);
  }

  if (hardLimitReached(session)) {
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

  // Starts after the new student turn is persisted, so the mood covers the bad
  // news the patient is about to hear, not just the turns before it. Re-read the
  // row so a concurrent assessment that just landed is the new baseline.
  const currentSession = getSession(sessionId) ?? session;
  const moodPromise = startMoodAssessment(
    currentSession,
    persona,
    record.briefing,
    listUtterances(sessionId),
  );

  const patientStartMs = Math.max(0, Date.now() - session.startedAt);
  let reply = "";

  const iterator = runPatientTurn({
    record,
    persona,
    session,
    history,
    studentMessage: text,
    investigations: listSessionInvestigations(sessionId),
  })[Symbol.asyncIterator]();

  let pending: Promise<IteratorResult<string>> | null = null;
  let mood: PatientDemeanour | null = null;
  let moodSettled = false;
  let moodEmitted = false;
  const never = new Promise<never>(() => {});

  const moodObserver = moodPromise.then(
    (value) => {
      mood = value;
      moodSettled = true;
      return value;
    },
    () => {
      moodSettled = true;
      return null;
    },
  );
  const moodBranch = moodObserver.then((value) => ({ kind: "mood" as const, value }));

  try {
    for (;;) {
      pending ??= iterator.next();
      const winner = await Promise.race([
        pending.then((result) => ({ kind: "token" as const, result })),
        moodEmitted ? never : moodBranch,
      ]);

      if (winner.kind === "mood") {
        moodEmitted = true;

        if (winner.value) {
          yield { type: "mood", mood: winner.value };
        }

        continue;
      }

      if (winner.result.done) {
        break;
      }

      const token = winner.result.value;
      pending = null;
      reply += token;
      yield { type: "token", token };
    }
  } finally {
    await iterator.return?.();
  }

  const trimmed = reply.trim();

  if (trimmed) {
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

  // Give a slow provider a short grace period so the mood usually lands before
  // done, but never hold the reply longer than that. The assessment keeps
  // running and still persists if this wait times out.
  if (!moodEmitted) {
    if (!moodSettled) {
      await Promise.race([moodObserver, delay(MOOD_DONE_WAIT_MS)]);
    }

    if (!moodEmitted && mood) {
      yield { type: "mood", mood };
    }
  }
}

/**
 * Starts the speech-to-speech call for a voice session. The call inherits the
 * session's hard limit through a timer, and patient transcripts arrive through
 * the realtime sideband. Call state is in memory only.
 */
export async function startVoiceCall(
  sessionId: string,
  sdpOffer: string,
): Promise<{ sdpAnswer: string }> {
  const session = getSession(sessionId);

  if (!session) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  if (session.mode !== "voice") {
    throw new SessionError("Session is not a voice session", "wrong_mode", 409);
  }

  if (session.status === "ended") {
    throw new SessionError("Session has ended", "ended", 409);
  }

  if (hardLimitReached(session)) {
    endSession(sessionId, "time_limit");
    throw new SessionError(
      "The time limit has been reached, so the session has ended.",
      "time_limit",
      409,
    );
  }

  const existing = voiceCalls.get(sessionId);

  if (existing?.call) {
    throw new SessionError(
      "A voice call is already active for this session",
      "call_active",
      409,
    );
  }

  const record = findRecord(session.recordId);
  const persona = findPersona(session.personaId);

  if (!record || !persona) {
    throw new SessionError("The record or persona for this session is missing", "unavailable", 500);
  }

  const controller = existing?.controller ?? new AbortController();
  const timer = existing?.timer ?? armHardLimitTimer(sessionId, session);
  // Keep the offset only in memory; after a restart the student audio is
  // placed with an offset of zero relative to the session start.
  const state: VoiceCallState = {
    controller,
    timer,
    callStartedMs: Math.max(0, Date.now() - session.startedAt),
    call: undefined,
  };
  voiceCalls.set(sessionId, state);

  let call;

  try {
    call = await getRealtime().createCall({
      sdp: sdpOffer,
      session: {
        instructions: buildVoiceInstructions(
          record,
          persona,
          session,
          listSessionInvestigations(sessionId),
        ),
        voice: openAiVoiceFor(session.voice),
      },
      signal: controller.signal,
      onPatientTranscript: (event) => persistPatientTranscript(session, event),
      onClosed: () => {
        const current = voiceCalls.get(sessionId);

        if (current === state) {
          current.call = undefined;
        }
      },
    });
  } catch (error) {
    if (!existing) {
      voiceCalls.delete(sessionId);
      clearTimeout(timer);
    }

    console.error("[session] voice call creation failed", error);
    throw new SessionError("The voice call could not be started", "unavailable", 500);
  }

  state.call = { callId: call.callId };

  return { sdpAnswer: call.sdpAnswer };
}

/**
 * Transcribes the whole-call student recording and merges its segments into
 * the transcript. Consecutive segments with no patient turn between them form
 * one student utterance. Audio is not stored after transcription.
 */
export async function submitVoiceAudio(
  sessionId: string,
  input: VoiceAudioInput,
): Promise<{ utterances: number }> {
  const session = getSession(sessionId);

  if (!session) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  if (session.mode !== "voice") {
    throw new SessionError("Session is not a voice session", "wrong_mode", 409);
  }

  if (
    getFeedback(sessionId) ||
    voiceEvaluationRunning.has(sessionId) ||
    pipelineStarted.has(sessionId)
  ) {
    throw new SessionError("Session has already been evaluated", "evaluated", 409);
  }

  if (voiceAudioUploads.has(sessionId)) {
    throw new SessionError("Voice audio was already submitted", "audio_received", 409);
  }

  voiceAudioUploads.add(sessionId);

  const state = voiceCalls.get(sessionId);
  const baseMs = Math.max(
    0,
    (state?.callStartedMs ?? 0) + Math.max(0, input.offsetMs),
  );

  let transcription: Transcription | undefined;
  let transcriptionFailure: Error | undefined;

  try {
    transcription = await getLlm().transcribe({
      audio: input.audio,
      filename: input.filename,
      mimeType: input.mimeType,
    });
  } catch (error) {
    transcriptionFailure = error instanceof Error ? error : new Error(String(error));
    // Never drop a student transcript silently: keep the full provider error
    // in the server log and return an error after the pipeline is scheduled.
    console.error(
      `[session] voice transcription failed for session ${sessionId}; the session will be scored without student turns`,
      error,
    );
  }

  let utterances = 0;
  let persistenceFailure: Error | undefined;

  if (transcription) {
    try {
      utterances = persistStudentTranscript(session, baseMs, transcription);
    } catch (error) {
      persistenceFailure = error instanceof Error ? error : new Error(String(error));
      console.error(
        `[session] voice transcript persistence failed for session ${sessionId}`,
        error,
      );
    }
  }

  voiceAudioComplete.add(sessionId);

  if (getSession(sessionId)?.status === "ended") {
    // Evaluate with whatever transcript exists, even when the upload failed.
    triggerVoiceEvaluation(sessionId);
  }

  const failure = transcriptionFailure ?? persistenceFailure;

  if (failure) {
    throw new SessionError(
      `The student recording could not be transcribed: ${failure.message}`,
      "transcription_failed",
      502,
    );
  }

  return { utterances };
}

function persistStudentTranscript(
  session: Session,
  baseMs: number,
  transcription: Transcription,
): number {
  const patientTurns = listUtterances(session.id).filter(
    (utterance) => utterance.speaker === "patient",
  );
  const sourceSegments =
    transcription.segments.length > 0
      ? transcription.segments
      : transcription.text.trim()
        ? [{ start: 0, end: 0, text: transcription.text }]
        : [];
  const segments = sourceSegments
    .map((segment) => {
      const startMs = Math.max(0, Math.round(baseMs + segment.start * 1000));
      const endMs = Math.max(startMs, Math.round(baseMs + segment.end * 1000));

      return { text: segment.text.trim(), startMs, endMs };
    })
    .filter((segment) => segment.text.length > 0);

  const groups: Array<{ startMs: number; endMs: number; parts: string[] }> = [];
  let previousStartMs: number | undefined;

  for (const segment of segments) {
    const group = groups.at(-1);
    const patientBetween =
      previousStartMs !== undefined &&
      patientTurns.some(
        (utterance) =>
          utterance.startMs > previousStartMs! && utterance.startMs <= segment.startMs,
      );

    if (!group || patientBetween) {
      groups.push({
        startMs: segment.startMs,
        endMs: segment.endMs,
        parts: [segment.text],
      });
    } else {
      group.endMs = Math.max(group.endMs, segment.endMs);
      group.parts.push(segment.text);
    }

    previousStartMs = segment.startMs;
  }

  for (const group of groups) {
    insertUtterance({
      id: crypto.randomUUID(),
      sessionId: session.id,
      speaker: "student",
      text: group.parts.join(" "),
      startMs: group.startMs,
      endMs: group.endMs,
    });
  }

  return groups.length;
}

export type { MoodAssessment, MoodContext } from "./mood.js";
export {
  simulateConversation,
  SIMULATED_SDP_OFFER,
  type SimulateConversationInput,
  type SimulatedConversation,
  type SimulatedTurn,
} from "./simulate.js";

/**
 * Orders one catalogue test. The result is frozen at order time: the record's
 * stored result when it lists the test, otherwise the filler. The cost is
 * added to the session clock, so a test that does not fit into the remaining
 * time is refused. Ordering the same test again returns the first order and
 * costs nothing. A voice call gets updated instructions and a re-armed
 * hard-limit timer.
 */
export function orderInvestigation(
  sessionId: string,
  testId: string,
): { investigation: OrderedInvestigation; created: boolean } {
  const test = findInvestigation(testId);

  if (!test) {
    throw new SessionError(`Unknown investigation "${testId}"`, "unknown_test", 400);
  }

  const found = getSession(sessionId);

  if (!found) {
    throw new SessionError("Session not found", "not_found", 404);
  }

  const session = autoEndExpired(found);

  if (session.status === "ended") {
    throw new SessionError("Session has ended", "ended", 409);
  }

  const existing = listSessionInvestigations(sessionId).find((entry) => entry.testId === testId);

  if (existing) {
    return { investigation: existing, created: false };
  }

  const remainingMs = session.hardLimitMinutes * MINUTE_MS - sessionClockMs(session);

  // A test that would use up the rest of the time is refused as well: it
  // would end the session the moment its result arrives.
  if (test.costMinutes * MINUTE_MS >= remainingMs) {
    throw new SessionError(
      `${test.name} takes ${test.costMinutes} min, which does not fit into the remaining time.`,
      "insufficient_time",
      409,
    );
  }

  const record = findRecord(session.recordId);

  if (!record) {
    throw new SessionError("The record for this session is no longer available", "unavailable", 500);
  }

  const stored = record.investigations.find((entry) => entry.testId === testId);
  const id = crypto.randomUUID();

  insertSessionInvestigation({
    id,
    sessionId,
    testId,
    result: stored?.result ?? fillerResult(test, sessionId),
    costMinutes: test.costMinutes,
    orderedAtMs: Math.max(0, Date.now() - session.startedAt),
  });

  if (session.mode === "voice") {
    refreshVoiceCall(session);
  }

  const investigation = listSessionInvestigations(sessionId).find((entry) => entry.id === id);

  if (!investigation) {
    throw new SessionError("The investigation could not be stored", "unavailable", 500);
  }

  return { investigation, created: true };
}

/** Re-arms the hard-limit timer and tells the voice patient about new results. */
function refreshVoiceCall(session: Session): void {
  const state = voiceCalls.get(session.id);

  if (!state) {
    return;
  }

  clearTimeout(state.timer);
  state.timer = armHardLimitTimer(session.id, session);

  const callId = state.call?.callId;
  const record = findRecord(session.recordId);
  const persona = findPersona(session.personaId);

  if (!callId || !record || !persona) {
    return;
  }

  const instructions = buildVoiceInstructions(
    record,
    persona,
    session,
    listSessionInvestigations(session.id),
  );

  void getRealtime()
    .updateInstructions(callId, instructions)
    .catch((error: unknown) => {
      console.error(`[session] voice instructions update failed for session ${session.id}`, error);
    });
}
