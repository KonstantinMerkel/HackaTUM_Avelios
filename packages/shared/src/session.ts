import { z } from "zod";
import { SexSchema } from "./record.js";

export const SessionModeSchema = z.enum(["text", "voice"]);
export type SessionMode = z.infer<typeof SessionModeSchema>;

export const SessionStatusSchema = z.enum(["active", "ended"]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const EndReasonSchema = z.enum(["student", "time_limit"]);
export type EndReason = z.infer<typeof EndReasonSchema>;

export const SpeakerSchema = z.enum(["student", "patient"]);
export type Speaker = z.infer<typeof SpeakerSchema>;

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
  endReason: EndReasonSchema.nullable(),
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
});
export type SessionView = z.infer<typeof SessionViewSchema>;

export const SessionDetailSchema = z.object({
  session: SessionViewSchema,
  utterances: z.array(UtteranceSchema),
});
export type SessionDetail = z.infer<typeof SessionDetailSchema>;

/**
 * A case selected but not started yet. It exposes the same briefing surface as
 * SessionView and never the diagnosis, checklist or expected duration.
 */
export const DraftViewSchema = z.object({
  id: z.string(),
  patientName: z.string(),
  age: z.number().int().min(0).max(130),
  sex: SexSchema,
  briefing: z.string(),
  hardLimitMinutes: z.number().int().positive(),
});
export type DraftView = z.infer<typeof DraftViewSchema>;

export const StartSessionRequestSchema = z.object({
  mode: SessionModeSchema.default("text"),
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
});
export type EndSessionRequest = z.infer<typeof EndSessionRequestSchema>;

/** Server-sent events emitted by POST /api/sessions/:id/messages. */
export const SessionStreamEventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("token"), token: z.string() }),
  z.object({ event: z.literal("done"), sessionId: z.string() }),
  z.object({ event: z.literal("error"), message: z.string() }),
]);
export type SessionStreamEvent = z.infer<typeof SessionStreamEventSchema>;
