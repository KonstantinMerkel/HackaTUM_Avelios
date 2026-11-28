import type {
  EndReason,
  Session,
  SessionDetail,
  SessionMode,
  SessionView,
} from "@app/shared";

export interface StartSessionInput {
  mode: SessionMode;
}

/**
 * Starts a conversation. Selects a record/persona pair through the scheduler,
 * generates the per-session patient name, voice and concerns attachment, and
 * persists both the student's utterances and the patient's replies.
 */
export function startSession(input: StartSessionInput = { mode: "text" }): Session {
  throw new Error("startSession is not implemented");
}

/**
 * Ends a session. A time-limit end is persisted with reason "time_limit";
 * the route uses reason "student" for an explicit end.
 */
export function endSession(
  sessionId: string,
  reason: EndReason,
  suspectedDiagnosis?: string,
): Session {
  throw new Error("endSession is not implemented");
}

export function getSession(sessionId: string): Session | undefined {
  throw new Error("getSession is not implemented");
}

/** Session plus its transcript, in utterance order. */
export function getSessionDetail(sessionId: string): SessionDetail | undefined {
  throw new Error("getSessionDetail is not implemented");
}

/**
 * Maps the internal session to the student-visible view. Loads the record for
 * age, sex, briefing and expected duration; never exposes diagnosis or checklist.
 */
export function toSessionView(session: Session): SessionView {
  throw new Error("toSessionView is not implemented");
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
  throw new Error("sendStudentMessage is not implemented");
}
