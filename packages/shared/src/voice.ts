import { z } from "zod";

/**
 * One timed piece of a speech-to-text transcript. Timings are seconds from
 * the start of the submitted audio, which voice mode offsets into session
 * relative milliseconds.
 */
export const TranscriptionSegmentSchema = z.object({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  text: z.string(),
});
export type TranscriptionSegment = z.infer<typeof TranscriptionSegmentSchema>;

export const TranscriptionSchema = z.object({
  text: z.string(),
  segments: z.array(TranscriptionSegmentSchema),
});
export type Transcription = z.infer<typeof TranscriptionSchema>;

/**
 * Query parameters for the whole-call student audio upload. `offsetMs` is the
 * browser-measured delay between the session start and the recording start.
 */
export const VoiceAudioUploadQuerySchema = z.object({
  offsetMs: z.coerce.number().int().nonnegative().default(0),
});
export type VoiceAudioUploadQuery = z.infer<typeof VoiceAudioUploadQuerySchema>;

/** Result of a whole-call student audio upload. */
export const VoiceAudioUploadResultSchema = z.object({
  ok: z.literal(true),
  /** Number of student utterances persisted from the transcription. */
  utterances: z.number().int().nonnegative(),
});
export type VoiceAudioUploadResult = z.infer<typeof VoiceAudioUploadResultSchema>;

/**
 * Returned with 202 when a voice session has ended but its transcript is still
 * being assembled, so the client should poll for feedback.
 */
export const FeedbackPendingSchema = z.object({
  status: z.literal("pending"),
});
export type FeedbackPending = z.infer<typeof FeedbackPendingSchema>;

