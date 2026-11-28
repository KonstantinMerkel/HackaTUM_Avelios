import { z } from "zod";

export const MetricKeySchema = z.enum([
  "conversationBalance",
  "empathy",
  "goalDirectedness",
  "layComprehensibility",
  "timeManagement",
]);
export type MetricKey = z.infer<typeof MetricKeySchema>;

export const METRIC_KEYS = MetricKeySchema.options;

/** 0-100, or null when the metric does not apply (e.g. balance in text mode). */
export const MetricScoreSchema = z.number().min(0).max(100).nullable();
export type MetricScore = z.infer<typeof MetricScoreSchema>;

export const ConversationBalanceDetailsSchema = z.object({
  studentSpeakingMs: z.number().int().nonnegative(),
  patientSpeakingMs: z.number().int().nonnegative(),
  studentSharePercent: z.number().min(0).max(100),
  interruptionCount: z.number().int().nonnegative(),
  longestStudentMonologueMs: z.number().int().nonnegative(),
});
export type ConversationBalanceDetails = z.infer<typeof ConversationBalanceDetailsSchema>;

export const EmpathyDetailsSchema = z.object({
  opportunities: z.number().int().nonnegative(),
  addressed: z.number().int().nonnegative(),
  missedOpportunityUtteranceIds: z.array(z.string()),
});
export type EmpathyDetails = z.infer<typeof EmpathyDetailsSchema>;

export const GoalDirectednessDetailsSchema = z.object({
  questionsAsked: z.number().int().nonnegative(),
  relevantQuestions: z.number().int().nonnegative(),
  redundantQuestionUtteranceIds: z.array(z.string()),
  structureScore: MetricScoreSchema,
});
export type GoalDirectednessDetails = z.infer<typeof GoalDirectednessDetailsSchema>;

export const LayComprehensibilityDetailsSchema = z.object({
  jargonTerms: z.array(
    z.object({
      term: z.string(),
      plainAlternative: z.string(),
    }),
  ),
  averageSentenceWords: z.number().nonnegative(),
  readabilityScore: MetricScoreSchema,
});
export type LayComprehensibilityDetails = z.infer<typeof LayComprehensibilityDetailsSchema>;

export const TimeManagementDetailsSchema = z.object({
  actualDurationMs: z.number().int().nonnegative(),
  expectedDurationMs: z.number().int().nonnegative(),
  checklistCoveragePercent: z.number().min(0).max(100),
});
export type TimeManagementDetails = z.infer<typeof TimeManagementDetailsSchema>;

/**
 * One scored skill. Discriminated on `key` so `details` is typed per metric.
 */
export const MetricResultSchema = z.discriminatedUnion("key", [
  z.object({
    key: z.literal("conversationBalance"),
    score: MetricScoreSchema,
    summary: z.string(),
    details: ConversationBalanceDetailsSchema,
  }),
  z.object({
    key: z.literal("empathy"),
    score: MetricScoreSchema,
    summary: z.string(),
    details: EmpathyDetailsSchema,
  }),
  z.object({
    key: z.literal("goalDirectedness"),
    score: MetricScoreSchema,
    summary: z.string(),
    details: GoalDirectednessDetailsSchema,
  }),
  z.object({
    key: z.literal("layComprehensibility"),
    score: MetricScoreSchema,
    summary: z.string(),
    details: LayComprehensibilityDetailsSchema,
  }),
  z.object({
    key: z.literal("timeManagement"),
    score: MetricScoreSchema,
    summary: z.string(),
    details: TimeManagementDetailsSchema,
  }),
]);
export type MetricResult = z.infer<typeof MetricResultSchema>;

export const TranscriptMarkerKindSchema = z.enum(["positive", "negative"]);
export type TranscriptMarkerKind = z.infer<typeof TranscriptMarkerKindSchema>;

export const TranscriptMarkerSchema = z.object({
  utteranceId: z.string(),
  metric: MetricKeySchema,
  kind: TranscriptMarkerKindSchema,
  note: z.string(),
  /** True when the signal behind this marker was below the confidence threshold. */
  uncertain: z.boolean().optional(),
});
export type TranscriptMarker = z.infer<typeof TranscriptMarkerSchema>;

export const FulfillmentPointSchema = z.object({
  tMs: z.number().int().nonnegative(),
  percent: z.number().min(0).max(100),
  checklistItemId: z.string(),
  finding: z.string(),
});
export type FulfillmentPoint = z.infer<typeof FulfillmentPointSchema>;

export const ChecklistSourceSchema = z.enum(["case", "standard"]);
export type ChecklistSource = z.infer<typeof ChecklistSourceSchema>;

export const ChecklistResultSchema = z.object({
  itemId: z.string(),
  source: ChecklistSourceSchema,
  category: z.string(),
  finding: z.string(),
  covered: z.boolean(),
  coveredAtUtteranceId: z.string().nullable(),
});
export type ChecklistResult = z.infer<typeof ChecklistResultSchema>;

export const DiagnosisMatchSchema = z.enum(["correct", "partial", "incorrect"]);
export type DiagnosisMatch = z.infer<typeof DiagnosisMatchSchema>;

export const DiagnosisComparisonSchema = z.object({
  suspected: z.string(),
  actual: z.string(),
  match: DiagnosisMatchSchema,
  explanation: z.string(),
});
export type DiagnosisComparison = z.infer<typeof DiagnosisComparisonSchema>;

export const FeedbackSchema = z.object({
  sessionId: z.string(),
  metrics: z.array(MetricResultSchema),
  wentWell: z.array(z.string()),
  lacking: z.array(z.string()),
  forgotten: z.array(z.string()),
  diagnosis: DiagnosisComparisonSchema.nullable(),
  fulfillment: z.array(FulfillmentPointSchema),
  markers: z.array(TranscriptMarkerSchema),
  checklist: z.array(ChecklistResultSchema),
  durationMs: z.number().int().nonnegative(),
  expectedDurationMs: z.number().int().nonnegative(),
  /** Which evaluator produced the signals behind this feedback. */
  evaluator: z.enum(["jev", "llm"]).optional(),
});
export type Feedback = z.infer<typeof FeedbackSchema>;
