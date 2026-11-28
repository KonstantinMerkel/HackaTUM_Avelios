import { z } from "zod";
import { SessionOutcomeSchema, SessionScoreSchema } from "./score.js";
import {
  MetricKeySchema,
  MetricScoreSchema,
  TimeEffectivenessVerdictSchema,
  TranscriptMarkerKindSchema,
} from "./feedback.js";

/** Dashboard radar and trend aggregates use the most recent N sessions. */
export const DASHBOARD_WINDOW_SESSIONS = 10;

export const DashboardRadarPointSchema = z.object({
  key: MetricKeySchema,
  /** Recent-window average, except timeEffectiveness, which is all sessions. */
  average: MetricScoreSchema,
});
export type DashboardRadarPoint = z.infer<typeof DashboardRadarPointSchema>;

/**
 * One point per session for the trend lines. `scores` always contains every
 * metric key; N/A metrics are null. `fulfillmentPercent` is the final
 * cumulative fulfillment for that session.
 */
export const DashboardSessionPointSchema = z.object({
  sessionId: z.string(),
  startedAt: z.number().int(),
  scores: z.record(MetricKeySchema, MetricScoreSchema),
  fulfillmentPercent: MetricScoreSchema,
});
export type DashboardSessionPoint = z.infer<typeof DashboardSessionPointSchema>;

export const DashboardMissedCategorySchema = z.object({
  category: z.string(),
  coverageRate: z.number().min(0).max(100),
});
export type DashboardMissedCategory = z.infer<typeof DashboardMissedCategorySchema>;

export const DashboardSessionSummarySchema = z.object({
  sessionId: z.string(),
  startedAt: z.number().int(),
  /** Case title safe to show, for example the chief complaint. */
  diagnosisHiddenTitle: z.string(),
  /** Weighted session score (skills, coverage, diagnosis); null until scored. */
  overallScore: MetricScoreSchema,
  /** Diagnostic outcome; null until scored. */
  outcome: SessionOutcomeSchema.nullable(),
  /** Full score with its parts, for the expandable breakdown; null until scored. */
  score: SessionScoreSchema.nullable(),
});
export type DashboardSessionSummary = z.infer<typeof DashboardSessionSummarySchema>;

/** A transcript moment behind the weakest metric, linked back to its session. */
export const DashboardWeakestMarkerSchema = z.object({
  sessionId: z.string(),
  utteranceId: z.string(),
  kind: TranscriptMarkerKindSchema,
  note: z.string(),
  /** True when the signal behind this marker was below the confidence threshold. */
  uncertain: z.boolean().optional(),
});
export type DashboardWeakestMarker = z.infer<typeof DashboardWeakestMarkerSchema>;

export const DashboardWeakestMetricSchema = z.object({
  key: MetricKeySchema,
  average: MetricScoreSchema,
  markers: z.array(DashboardWeakestMarkerSchema),
});
export type DashboardWeakestMetric = z.infer<typeof DashboardWeakestMetricSchema>;

/** Time effectiveness over every evaluated session, not just the recent window. */
export const DashboardTimeEffectivenessSchema = z.object({
  averageScore: MetricScoreSchema,
  /** Share of evaluated sessions finished at or before the expected duration. */
  withinExpectedPercent: z.number().min(0).max(100).nullable(),
  sessionCount: z.number().int().nonnegative(),
  verdictCounts: z.record(TimeEffectivenessVerdictSchema, z.number().int().nonnegative()),
});
export type DashboardTimeEffectiveness = z.infer<typeof DashboardTimeEffectivenessSchema>;

export const DashboardSchema = z.object({
  sessionCount: z.number().int().nonnegative(),
  windowSize: z.number().int().positive(),
  radar: z.array(DashboardRadarPointSchema),
  trend: z.array(DashboardSessionPointSchema),
  mostMissedCategories: z.array(DashboardMissedCategorySchema),
  sessions: z.array(DashboardSessionSummarySchema),
  weakestMetric: DashboardWeakestMetricSchema.nullable(),
  timeEffectiveness: DashboardTimeEffectivenessSchema,
});
export type Dashboard = z.infer<typeof DashboardSchema>;
