import { z } from "zod";
import { OrderedInvestigationSchema } from "./investigation.js";
import { PersonaSchema } from "./persona.js";
import { MedicalRecordSchema, SexSchema } from "./record.js";

export const SessionModeSchema = z.enum(["text", "voice"]);
export type SessionMode = z.infer<typeof SessionModeSchema>;

export const SessionStatusSchema = z.enum(["active", "ended"]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const EndReasonSchema = z.enum(["student", "time_limit"]);
export type EndReason = z.infer<typeof EndReasonSchema>;

export const SpeakerSchema = z.enum(["student", "patient"]);
export type Speaker = z.infer<typeof SpeakerSchema>;

/**
 * How the patient looks when the case opens and as the conversation moves.
 * The initial value comes only from the persona's free-text baseline emotion;
 * later values come from the decision model reading the visible conversation.
 * Neither path reads medical fields, so the face leaks nothing about the case.
 */
export const PatientDemeanourSchema = z.enum([
  "neutral",
  "worried",
  "scared",
  "inPain",
  "relieved",
  "angry",
]);
export type PatientDemeanour = z.infer<typeof PatientDemeanourSchema>;

/**
 * A training conversation. Timestamps are epoch milliseconds. `startedAt` and
 * `endedAt` are absolute; utterance timings are relative to `startedAt`, which
 * keeps transcript timing independent of wall-clock skew and lets voice mode
 * use the same transcript model later.
 */
export const SessionSchema = z.object({
  id: z.string(),
  recordId: z.string(),
  personaId: z.string(),
  patientName: z.string(),
  voice: z.string(),
  /** How the persona's concerns attach to this record's complaint. */
  concernsAttachment: z.string(),
  mode: SessionModeSchema,
  status: SessionStatusSchema,
  startedAt: z.number().int(),
  endedAt: z.number().int().nullable(),
  hardLimitMinutes: z.number().int().positive(),
  suspectedDiagnosis: z.string().nullable(),
  /** Investigations or management the student would do next, free text. */
  nextSteps: z.string().nullable(),
  endReason: EndReasonSchema.nullable(),
  /** Last mood the decision model assigned; null until the first turn. */
  mood: PatientDemeanourSchema.nullable(),
});
export type Session = z.infer<typeof SessionSchema>;

/**
 * One turn in the transcript. `startMs` and `endMs` are relative to the
 * session's `startedAt`; endMs may equal startMs when timing is unavailable.
 */
export const UtteranceSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  speaker: SpeakerSchema,
  text: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
});
export type Utterance = z.infer<typeof UtteranceSchema>;

/**
 * What the student may see about a session. The diagnosis, checklist and raw
 * record stay hidden. The chief complaint is only revealed through `briefing`.
 */
export const SessionViewSchema = z.object({
  id: z.string(),
  patientName: z.string(),
  age: z.number().int().min(0).max(130),
  sex: SexSchema,
  briefing: z.string(),
  mode: SessionModeSchema,
  status: SessionStatusSchema,
  startedAt: z.number().int(),
  endedAt: z.number().int().nullable(),
  hardLimitMinutes: z.number().int().positive(),
  /** Facial state from the persona's baseline emotion; optional for old views. */
  demeanour: PatientDemeanourSchema.optional(),
  /** Virtual minutes added by ordered investigations; they count toward the hard limit. */
  penaltyMinutes: z.number().int().nonnegative(),
});
export type SessionView = z.infer<typeof SessionViewSchema>;

/**
 * Hidden case data for developers tuning the AI. Only sent when the backend
 * runs with `DEV_MODE=1`; it spoils the case, so students never see it.
 */
export const SessionDevInfoSchema = z.object({
  persona: PersonaSchema,
  voice: z.string(),
  concernsAttachment: z.string(),
  record: MedicalRecordSchema,
});
export type SessionDevInfo = z.infer<typeof SessionDevInfoSchema>;

/**
 * The case and the patient behind a finished session, for the reveal card on
 * the feedback page. Only served once the session has ended, from its own
 * endpoint, so SessionDetail never carries the diagnosis. The checklist is
 * left out: feedback already shows it with what was covered.
 */
export const SessionRevealSchema = z.object({
  record: MedicalRecordSchema.omit({ checklist: true }),
  persona: PersonaSchema,
  /** The worry the patient was given for this session. */
  concernsAttachment: z.string(),
});
export type SessionReveal = z.infer<typeof SessionRevealSchema>;

export const SessionDetailSchema = z.object({
  session: SessionViewSchema,
  utterances: z.array(UtteranceSchema),
  /** Investigations the student ordered, with their results, in order. */
  investigations: z.array(OrderedInvestigationSchema),
  /** Present only in dev mode (`DEV_MODE=1`). */
  dev: SessionDevInfoSchema.optional(),
});
export type SessionDetail = z.infer<typeof SessionDetailSchema>;

/**
 * A case selected but not started yet. It exposes the same briefing surface as
 * SessionView and never the diagnosis, checklist or expected duration. `dev`
 * is only present when the backend runs with `DEV_MODE=1`.
 */
export const DraftViewSchema = z.object({
  id: z.string(),
  patientName: z.string(),
  age: z.number().int().min(0).max(130),
  sex: SexSchema,
  briefing: z.string(),
  hardLimitMinutes: z.number().int().positive(),
  /** Facial state from the persona's baseline emotion; optional for old views. */
  demeanour: PatientDemeanourSchema.optional(),
  /** Hidden case data, only sent in dev mode (`DEV_MODE=1`). */
  dev: SessionDevInfoSchema.optional(),
});
export type DraftView = z.infer<typeof DraftViewSchema>;

export const CreateDraftRequestSchema = z.object({
  /** Restricts the draw to the records matching this patient set. */
  patientSetId: z.string().min(1).optional(),
});
export type CreateDraftRequest = z.infer<typeof CreateDraftRequestSchema>;

export const StartSessionRequestSchema = z.object({
  mode: SessionModeSchema.default("text"),
  /** Restricts the draw to the records matching this patient set. */
  patientSetId: z.string().optional(),
  /** Starts the case from a draft created by POST /api/drafts. */
  draftId: z.string().min(1).optional(),
});
export type StartSessionRequest = z.infer<typeof StartSessionRequestSchema>;

export const SendMessageRequestSchema = z.object({
  text: z.string().min(1),
});
export type SendMessageRequest = z.infer<typeof SendMessageRequestSchema>;

export const EndSessionRequestSchema = z.object({
  suspectedDiagnosis: z.string().min(1).optional(),
  nextSteps: z.string().min(1).optional(),
});
export type EndSessionRequest = z.infer<typeof EndSessionRequestSchema>;

/** Server-sent events emitted by POST /api/sessions/:id/messages. */
export const SessionStreamEventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("token"), token: z.string() }),
  /** The patient's expression changed after this student turn. */
  z.object({ event: z.literal("mood"), mood: PatientDemeanourSchema }),
  z.object({ event: z.literal("done"), sessionId: z.string() }),
  z.object({ event: z.literal("error"), message: z.string() }),
]);
export type SessionStreamEvent = z.infer<typeof SessionStreamEventSchema>;
