import type { PatientDemeanour, Session, Utterance } from "@app/shared";
import { emitMockPatientTranscript, getMockCalls, getRealtime } from "../realtime/index.js";
import { runPatientTurn } from "../runner/index.js";
import {
  createDraft,
  getMoodTrace,
  getSession,
  sendStudentMessage,
  startSession,
  startVoiceCall,
} from "./index.js";
import type { MoodAssessment } from "./mood.js";
import { findPersona, findRecord, insertUtterance } from "./repository.js";

/** A fake browser offer; the realtime mock accepts any SDP. */
export const SIMULATED_SDP_OFFER =
  "v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=converse\r\nt=0 0\r\n";

const MOOD_TRACE_POLL_MS = 5;
const MOOD_TRACE_TIMEOUT_MS = 5_000;

export interface SimulateConversationInput {
  mode: "text" | "voice";
  /** Explicit case; pass together with `personaId`. Absent means a scheduler draw. */
  recordId?: string;
  personaId?: string;
  turns: string[];
  /**
   * Voice only. Production inserts no student text during a call: the student
   * audio is transcribed afterwards, so the patient transcript is the only
   * visible turn. Setting this inserts the student line before the patient turn
   * to compare the two shapes.
   */
  voiceStudentTextVisible?: boolean;
}

export interface SimulatedTurn {
  /** 1-based turn number. */
  turn: number;
  student: string;
  patientReply: string;
  /** Mood events the reply stream emitted (text mode only). */
  moodEvents: PatientDemeanour[];
  /** The session's stored mood after the turn. */
  storedMood: PatientDemeanour | null;
  /** Mood assessments recorded while this turn ran. */
  assessments: MoodAssessment[];
}

export interface SimulatedConversation {
  mode: "text" | "voice";
  sessionId: string;
  draftId: string;
  recordId: string;
  personaId: string;
  patientName: string;
  voiceStudentTextVisible: boolean;
  turns: SimulatedTurn[];
  /** Every assessment of the session, oldest first. */
  trace: MoodAssessment[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Waits until at least `minimum` assessments were recorded. Voice assessments
 * run in the background after a patient transcript, so the driver has to wait
 * for the trace instead of a return value.
 */
async function waitForAssessments(sessionId: string, minimum: number): Promise<void> {
  const deadline = Date.now() + MOOD_TRACE_TIMEOUT_MS;

  while (getMoodTrace(sessionId).length < minimum) {
    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for the mood assessment of session ${sessionId} ` +
          `(${getMoodTrace(sessionId).length} of ${minimum} recorded)`,
      );
    }

    await sleep(MOOD_TRACE_POLL_MS);
  }
}

function currentSession(session: Session): Session {
  return getSession(session.id) ?? session;
}

/** Runs one text turn and returns the reply and streamed mood events. */
async function runTextTurn(
  session: Session,
  text: string,
): Promise<{ reply: string; moodEvents: PatientDemeanour[] }> {
  let reply = "";
  const moodEvents: PatientDemeanour[] = [];

  for await (const event of sendStudentMessage(session.id, text)) {
    if (event.type === "token") {
      reply += event.token;
    } else {
      moodEvents.push(event.mood);
    }
  }

  return { reply: reply.trim(), moodEvents };
}

/**
 * Runs one voice turn the way production sees it: the patient reply is
 * generated with the text runner (so it reacts to the student) and delivered as
 * a sideband transcript. With `studentVisible` the student line is inserted
 * first, which production never does during a call.
 *
 * `history` is the driver's own conversation memory, including student turns, so
 * a real runner still has context across turns. It is deliberately not the
 * database transcript: the stored mood assessment only ever sees patient lines.
 */
async function runVoiceTurn(
  session: Session,
  callId: string,
  text: string,
  studentVisible: boolean,
  history: Utterance[],
): Promise<string> {
  const record = findRecord(session.recordId);
  const persona = findPersona(session.personaId);

  if (!record || !persona) {
    throw new Error("The record or persona for this session is missing");
  }

  let reply = "";

  for await (const token of runPatientTurn({
    record,
    persona,
    session: currentSession(session),
    history,
    studentMessage: text,
  })) {
    reply += token;
  }

  const trimmed = reply.trim();
  const nowMs = Math.max(0, Date.now() - session.startedAt);

  if (studentVisible) {
    insertUtterance({
      id: crypto.randomUUID(),
      sessionId: session.id,
      speaker: "student",
      text,
      startMs: nowMs,
      endMs: nowMs,
    });
  }

  if (trimmed) {
    const endedMs = Math.max(nowMs, Date.now() - session.startedAt);

    emitMockPatientTranscript(callId, trimmed, {
      startedAtMs: session.startedAt + nowMs,
      endedAtMs: session.startedAt + endedMs,
    });
  }

  return trimmed;
}

/**
 * Drives a full conversation in the backend without a browser.
 *
 * The draft and session go through the normal session functions, so the
 * driver sees exactly what production sees: `sendStudentMessage` for text and
 * the realtime sideband for voice. Voice turns use the realtime mock because
 * patient transcripts cannot be injected into a real call; the reply text and
 * the mood assessment still use whatever runner/decider/LLM providers are
 * configured, including the real ones.
 */
export async function simulateConversation(
  input: SimulateConversationInput,
): Promise<SimulatedConversation> {
  if ((input.recordId === undefined) !== (input.personaId === undefined)) {
    throw new Error(
      "Pass recordId and personaId together, or neither to let the scheduler draw a pair.",
    );
  }

  if (input.turns.length === 0) {
    throw new Error("The conversation needs at least one student turn.");
  }

  const draft =
    input.recordId && input.personaId
      ? await createDraft({ pair: { recordId: input.recordId, personaId: input.personaId } })
      : await createDraft();

  const session = await startSession({ draftId: draft.id, mode: input.mode });
  const voiceStudentTextVisible = input.voiceStudentTextVisible ?? false;
  let callId: string | undefined;

  if (input.mode === "voice") {
    if (getRealtime().provider !== "mock") {
      throw new Error(
        "Voice simulation needs the realtime mock. Set REALTIME_MOCK=1 and retry.",
      );
    }

    await startVoiceCall(session.id, SIMULATED_SDP_OFFER);
    callId = getMockCalls().at(-1)?.callId;

    if (!callId) {
      throw new Error("The mocked realtime call did not register a call id.");
    }
  }

  const turns: SimulatedTurn[] = [];
  // Driver-side conversation memory for the voice runner. Production's realtime
  // model hears the student audio, but no student text is stored mid-call.
  const voiceHistory: Utterance[] = [];

  for (const [index, text] of input.turns.entries()) {
    const before = getMoodTrace(session.id).length;
    const turnStartMs = Math.max(0, Date.now() - session.startedAt);
    let reply = "";
    let moodEvents: PatientDemeanour[] = [];

    if (input.mode === "text") {
      const result = await runTextTurn(session, text);
      reply = result.reply;
      moodEvents = result.moodEvents;
    } else {
      reply = await runVoiceTurn(session, callId!, text, voiceStudentTextVisible, voiceHistory);
      voiceHistory.push({
        id: `simulated-${index}-student`,
        sessionId: session.id,
        speaker: "student",
        text,
        startMs: turnStartMs,
        endMs: turnStartMs,
      });

      if (reply) {
        const replyEndMs = Math.max(turnStartMs, Date.now() - session.startedAt);

        voiceHistory.push({
          id: `simulated-${index}-patient`,
          sessionId: session.id,
          speaker: "patient",
          text: reply,
          startMs: turnStartMs,
          endMs: replyEndMs,
        });
      }
    }

    if (reply) {
      await waitForAssessments(session.id, before + 1);
    }

    turns.push({
      turn: index + 1,
      student: text,
      patientReply: reply,
      moodEvents,
      storedMood: getSession(session.id)?.mood ?? null,
      assessments: getMoodTrace(session.id).slice(before),
    });
  }

  return {
    mode: input.mode,
    sessionId: session.id,
    draftId: draft.id,
    recordId: session.recordId,
    personaId: session.personaId,
    patientName: session.patientName,
    voiceStudentTextVisible: input.mode === "voice" ? voiceStudentTextVisible : false,
    turns,
    trace: getMoodTrace(session.id),
  };
}
