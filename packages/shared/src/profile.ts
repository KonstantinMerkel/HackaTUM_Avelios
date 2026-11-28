import { z } from "zod";

/**
 * Spaced repetition runs on underlying patterns, never on concrete cases:
 * skills (metric keys), checklist categories and record topics.
 */
export const PatternKindSchema = z.enum(["skill", "category", "topic"]);
export type PatternKind = z.infer<typeof PatternKindSchema>;

/** One scheduled pattern, in the style of an SM-2 item. */
export const PatternStateSchema = z.object({
  kind: PatternKindSchema,
  /** Exponential moving average of the pattern score, 0-100. */
  strength: z.number().min(0).max(100).default(0),
  /** SM-2 ease factor; grows with good results, floors at 1.3. */
  ease: z.number().min(1.3).max(3).default(2.5),
  /** Sessions until the pattern is due again. */
  interval: z.number().int().nonnegative().default(0),
  /** Session counter value at which the pattern is due. */
  dueAt: z.number().int().nonnegative().default(0),
  lastScore: z.number().min(0).max(100).nullable().default(null),
  reviewCount: z.number().int().nonnegative().default(0),
});
export type PatternState = z.infer<typeof PatternStateSchema>;

/**
 * Spaced-repetition state for the single local student profile. The shape is
 * intentionally extensible (`.catchall`) so the scheduler can grow new signals
 * without a database migration.
 */
export const SchedulerStateSchema = z
  .object({
    /** Number of feedback updates folded into the state. */
    sessionCount: z.number().int().nonnegative().default(0),
    /** Keyed by `${kind}:${name}`, e.g. `skill:empathy` or `topic:cardiology`. */
    patterns: z.record(z.string(), PatternStateSchema).default({}),
    /** Feedback session ids already folded in, for idempotent updates. */
    processedSessionIds: z.array(z.string()).default([]),
    seenPairs: z.array(
      z.object({
        recordId: z.string(),
        personaId: z.string(),
      }),
    ),
    topicExposure: z.record(z.string(), z.number().int().nonnegative()),
    missedCategoryCounts: z.record(z.string(), z.number().int().nonnegative()),
    metricAverages: z.record(z.string(), z.number()),
    lastFeedbackAt: z.number().int().nullable(),
  })
  .catchall(z.unknown());
export type SchedulerState = z.infer<typeof SchedulerStateSchema>;

export function createDefaultSchedulerState(): SchedulerState {
  return {
    sessionCount: 0,
    patterns: {},
    processedSessionIds: [],
    seenPairs: [],
    topicExposure: {},
    missedCategoryCounts: {},
    metricAverages: {},
    lastFeedbackAt: null,
  };
}

export const StudentProfileSchema = z.object({
  id: z.string(),
  schedulerState: SchedulerStateSchema,
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type StudentProfile = z.infer<typeof StudentProfileSchema>;
