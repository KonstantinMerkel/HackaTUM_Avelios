import { z } from "zod";

/**
 * Spaced-repetition state for the single local student profile. The shape is
 * intentionally extensible (`.catchall`) so the scheduler can grow new signals
 * without a database migration.
 */
export const SchedulerStateSchema = z
  .object({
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
