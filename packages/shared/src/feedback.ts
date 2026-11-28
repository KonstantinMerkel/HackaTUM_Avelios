import { z } from "zod";
import { InvestigationsFeedbackSchema } from "./investigation.js";
import { SessionScoreSchema } from "./score.js";

export const MetricKeySchema = z.enum([
  "conversationBalance",
  "empathy",
  "goalDirectedness",
  "layComprehensibility",
  "timeEffectiveness",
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

export const TimeEffectivenessVerdictSchema = z.enum([
  "within_expected",
  "over_expected",
  "time_limit",
]);
export type TimeEffectivenessVerdict = z.infer<typeof TimeEffectivenessVerdictSchema>;

export const TimeEffectivenessDetailsSchema = z.object({
  actualDurationMs: z.number().int().nonnegative(),
  expectedDurationMs: z.number().int().nonnegative(),
  hardLimitMs: z.number().int().nonnegative(),
  verdict: TimeEffectivenessVerdictSchema,
  /** Checklist coverage the score was computed from; absent in older feedback. */
  coveragePercent: z.number().int().min(0).max(100).optional(),
});
export type TimeEffectivenessDetails = z.infer<typeof TimeEffectivenessDetailsSchema>;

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
    key: z.literal("timeEffectiveness"),
    score: MetricScoreSchema,
    summary: z.string(),
    details: TimeEffectivenessDetailsSchema,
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

/** Are the named next steps appropriate, without unnecessary or harmful ones? */
export const NextStepsCorrectnessSchema = z.enum(["correct", "partial", "incorrect"]);
export type NextStepsCorrectness = z.infer<typeof NextStepsCorrectnessSchema>;

/** Do the named next steps cover the key steps for the case? */
export const NextStepsCompletenessSchema = z.enum(["complete", "partial", "incomplete"]);
export type NextStepsCompleteness = z.infer<typeof NextStepsCompletenessSchema>;

export const NextStepsAssessmentSchema = z.object({
  /** What the student entered. */
  entered: z.string(),
  correctness: NextStepsCorrectnessSchema,
  completeness: NextStepsCompletenessSchema,
  explanation: z.string(),
});
export type NextStepsAssessment = z.infer<typeof NextStepsAssessmentSchema>;

/**
 * One raw answer from the decision model, as it came back before gating.
 * Kept for debugging why a turn was or was not credited.
 */
export const RawDecisionAnswerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("noul"), noul: z.number().min(0).max(1) }),
  z.object({
    type: z.literal("choice"),
    choice: z.string(),
    probabilities: z.record(z.string(), z.number()),
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    type: z.literal("score"),
    score: z.number(),
    probabilities: z.record(z.string(), z.number()),
    confidence: z.number().min(0).max(1),
  }),
]);
export type RawDecisionAnswer = z.infer<typeof RawDecisionAnswerSchema>;

/** Gated per-turn signals of a student turn, plus the raw answers behind them. */
export const StudentTurnTraceSchema = z.object({
  utteranceId: z.string(),
  tone: z.string(),
  nurse: z.string(),
  respondsToEmotion: z.boolean(),
  unexplainedJargon: z.boolean(),
  coveredItemIds: z.array(z.string()),
  confidence: z.object({
    tone: z.number(),
    nurse: z.number(),
    jargon: z.number(),
    coverage: z.record(z.string(), z.number()),
  }),
  /** Raw decision answers keyed by question id; absent on the text LLM path. */
  raw: z.record(z.string(), RawDecisionAnswerSchema).optional(),
});
export type StudentTurnTrace = z.infer<typeof StudentTurnTraceSchema>;

export const PatientTurnTraceSchema = z.object({
  utteranceId: z.string(),
  isEmotional: z.boolean(),
  confidence: z.number(),
  replyUtteranceId: z.string().nullable().optional(),
  raw: z.record(z.string(), RawDecisionAnswerSchema).optional(),
});
export type PatientTurnTrace = z.infer<typeof PatientTurnTraceSchema>;

export const UncertainTraceSchema = z.object({
  kind: z.string(),
  utteranceId: z.string(),
  itemId: z.string().optional(),
  confidence: z.number(),
  note: z.string(),
});

/**
 * The evaluator's per-turn decisions behind a feedback, stored so a score can
 * be explained afterwards without re-running the provider. It carries nothing
 * the feedback does not already reveal after the session.
 */
export const EvaluationTraceSchema = z.object({
  provider: z.enum(["jev", "llm"]),
  student: z.array(StudentTurnTraceSchema),
  patient: z.array(PatientTurnTraceSchema),
  uncertain: z.array(UncertainTraceSchema),
  empathyFailed: z.boolean().optional(),
});
export type EvaluationTrace = z.infer<typeof EvaluationTraceSchema>;

const FeedbackObjectSchema = z.object({
  sessionId: z.string(),
  metrics: z.array(MetricResultSchema),
  wentWell: z.array(z.string()),
  lacking: z.array(z.string()),
  forgotten: z.array(z.string()),
  diagnosis: DiagnosisComparisonSchema.nullable(),
  /** Assessment of the entered next steps; null or absent when none were entered. */
  nextSteps: NextStepsAssessmentSchema.nullable().optional(),
  fulfillment: z.array(FulfillmentPointSchema),
  markers: z.array(TranscriptMarkerSchema),
  checklist: z.array(ChecklistResultSchema),
  durationMs: z.number().int().nonnegative(),
  /** Which evaluator produced the signals behind this feedback. */
  evaluator: z.enum(["jev", "llm"]).optional(),
  /** Weighted session score; absent on feedback stored before it existed (use sessionScoreOf). */
  score: SessionScoreSchema.optional(),
  /** Per-turn evaluator decisions; absent on feedback stored before it existed. */
  trace: EvaluationTraceSchema.optional(),
  /** Ordered and missed investigations; absent on feedback stored before they existed. */
  investigations: InvestigationsFeedbackSchema.optional(),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Feedback persisted before the time-management metric was removed still
 * carries that metric, its markers and an expected duration. Drop those fields
 * before validation so old rows can be read.
 */
function withoutLegacyFeedbackFields(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }

  const next: Record<string, unknown> = { ...value };
  delete next.expectedDurationMs;

  // Scores stored before next steps existed lack the decision part; drop them
  // so readers recompute with empty next steps.
  if (isRecord(next.score) && !("decision" in next.score)) {
    delete next.score;
  }

  if (Array.isArray(next.metrics)) {
    next.metrics = next.metrics.filter(
      (metric) => !isRecord(metric) || metric.key !== "timeManagement",
    );
  }

  if (Array.isArray(next.markers)) {
    next.markers = next.markers.filter(
      (marker) => !isRecord(marker) || marker.metric !== "timeManagement",
    );
  }

  return next;
}

export const FeedbackSchema = z.preprocess(withoutLegacyFeedbackFields, FeedbackObjectSchema);
export type Feedback = z.infer<typeof FeedbackSchema>;
