import { z } from "zod";

/**
 * How a finished session ended diagnostically. A session without a suspected
 * diagnosis (skipped, or ended by the time limit) is "missing" and is scored
 * like "incorrect", so skipping is never the safer choice.
 */
export const SessionOutcomeSchema = z.enum(["correct", "partial", "incorrect", "missing"]);
export type SessionOutcome = z.infer<typeof SessionOutcomeSchema>;

/**
 * The clinical decision (diagnosis and next steps together) as a traffic
 * light. This is what the outcome colour shows.
 */
export const DecisionLevelSchema = z.enum(["good", "mixed", "poor"]);
export type DecisionLevel = z.infer<typeof DecisionLevelSchema>;

/**
 * Decision value (0 to 100) from which a level applies. Good needs more than
 * 75, so a correct diagnosis with a shotgun list of tests (100 + 50) / 2 = 75
 * stays amber; green needs next steps that are at least mostly right.
 */
export const DECISION_LEVEL_THRESHOLDS = { good: 80, mixed: 25 } as const;

/**
 * Share of each component in the session score. The clinical decision is one
 * 30-point category split half and half between diagnosis and next steps.
 */
export const SESSION_SCORE_WEIGHTS = {
  skills: 0.4,
  coverage: 0.3,
  diagnosis: 0.15,
  nextSteps: 0.15,
} as const;

/** Diagnosis points per outcome. */
export const DIAGNOSIS_POINTS: Record<SessionOutcome, number> = {
  correct: 100,
  partial: 50,
  incorrect: 0,
  missing: 0,
};

/** Each of the two next-steps judgements is worth half of the next-steps value. */
const CORRECTNESS_POINTS = { correct: 50, partial: 25, incorrect: 0 } as const;
const COMPLETENESS_POINTS = { complete: 50, partial: 25, incomplete: 0 } as const;

export const SessionScoreSchema = z.object({
  /** Weighted total, 0 to 100. */
  total: z.number().min(0).max(100),
  outcome: SessionOutcomeSchema,
  /** Average of the scored communication metrics, null when none was scored. */
  skills: z.number().min(0).max(100).nullable(),
  /** Share of checklist items covered, null for an empty checklist. */
  coverage: z.number().min(0).max(100).nullable(),
  diagnosis: z.number().min(0).max(100),
  /** Next steps: 50 for correct (nothing unneeded) plus 50 for complete; 0 when empty. */
  nextSteps: z.number().min(0).max(100),
  /** Diagnosis and next steps together, 0 to 100. */
  decision: z.number().min(0).max(100),
  decisionLevel: DecisionLevelSchema,
  /**
   * Clinical part (coverage, diagnosis and next steps), used for record topics
   * in case selection. Communication skills are trained by personas, so they
   * do not steer which clinical area comes next.
   */
  clinical: z.number().min(0).max(100),
});
export type SessionScore = z.infer<typeof SessionScoreSchema>;

/** The fields of feedback the score depends on. */
export interface SessionScoreInput {
  metrics: { score: number | null }[];
  checklist: { covered: boolean }[];
  diagnosis: { match: "correct" | "partial" | "incorrect" } | null;
  nextSteps?: {
    correctness: keyof typeof CORRECTNESS_POINTS;
    completeness: keyof typeof COMPLETENESS_POINTS;
  } | null;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Weighted mean over the parts that exist; weights renormalise for missing parts. */
function weighted(parts: { value: number | null; weight: number }[]): number {
  const present = parts.filter((part): part is { value: number; weight: number } => part.value !== null);
  const weight = present.reduce((sum, part) => sum + part.weight, 0);
  return weight === 0 ? 0 : present.reduce((sum, part) => sum + part.value * part.weight, 0) / weight;
}

export function decisionLevelOf(decision: number): DecisionLevel {
  if (decision >= DECISION_LEVEL_THRESHOLDS.good) {
    return "good";
  }
  return decision >= DECISION_LEVEL_THRESHOLDS.mixed ? "mixed" : "poor";
}

/**
 * The single definition of a session's score. Evaluation stores it with the
 * feedback; readers of older feedback call this as a fallback, which scores
 * missing next steps as empty.
 */
export function computeSessionScore(input: SessionScoreInput): SessionScore {
  const outcome: SessionOutcome = input.diagnosis?.match ?? "missing";
  const scored = input.metrics.flatMap((metric) => (metric.score === null ? [] : [metric.score]));
  const skills = scored.length === 0 ? null : scored.reduce((sum, value) => sum + value, 0) / scored.length;
  const coverage =
    input.checklist.length === 0
      ? null
      : (input.checklist.filter((item) => item.covered).length / input.checklist.length) * 100;
  const diagnosis = DIAGNOSIS_POINTS[outcome];
  const nextSteps = input.nextSteps
    ? CORRECTNESS_POINTS[input.nextSteps.correctness] + COMPLETENESS_POINTS[input.nextSteps.completeness]
    : 0;
  const decision = (diagnosis + nextSteps) / 2;

  return {
    total: round(
      weighted([
        { value: skills, weight: SESSION_SCORE_WEIGHTS.skills },
        { value: coverage, weight: SESSION_SCORE_WEIGHTS.coverage },
        { value: diagnosis, weight: SESSION_SCORE_WEIGHTS.diagnosis },
        { value: nextSteps, weight: SESSION_SCORE_WEIGHTS.nextSteps },
      ]),
    ),
    outcome,
    skills: skills === null ? null : round(skills),
    coverage: coverage === null ? null : round(coverage),
    diagnosis,
    nextSteps,
    decision: round(decision),
    decisionLevel: decisionLevelOf(decision),
    clinical: round(
      weighted([
        { value: coverage, weight: SESSION_SCORE_WEIGHTS.coverage },
        { value: diagnosis, weight: SESSION_SCORE_WEIGHTS.diagnosis },
        { value: nextSteps, weight: SESSION_SCORE_WEIGHTS.nextSteps },
      ]),
    ),
  };
}

/** Stored score when present, otherwise computed (feedback saved before scores existed). */
export function sessionScoreOf(feedback: SessionScoreInput & { score?: SessionScore | undefined }): SessionScore {
  return feedback.score ?? computeSessionScore(feedback);
}

export interface SessionScoreHalf {
  key: "diagnosis" | "nextSteps";
  label: string;
  points: number;
  max: number;
}

export interface SessionScorePart {
  key: "skills" | "coverage" | "decision";
  label: string;
  /** Points this part contributes to the total. */
  points: number;
  /** Points this part could contribute; parts that do not apply drop out and the rest scale up. */
  max: number;
  /** The part's own value, 0 to 100. */
  value: number;
  /** The decision part is split half and half into diagnosis and next steps. */
  halves?: SessionScoreHalf[];
}

const PART_WEIGHT = {
  skills: SESSION_SCORE_WEIGHTS.skills,
  coverage: SESSION_SCORE_WEIGHTS.coverage,
  decision: SESSION_SCORE_WEIGHTS.diagnosis + SESSION_SCORE_WEIGHTS.nextSteps,
} as const;

/**
 * The total split into the points each part contributed, e.g. communication
 * 26/40, checklist 21/30, decision 15/30 (diagnosis 15/15, next steps 0/15).
 * The points add up to the total.
 */
export function sessionScoreParts(score: SessionScore): SessionScorePart[] {
  const parts = [
    { key: "skills" as const, label: "Communication", value: score.skills },
    { key: "coverage" as const, label: "Checklist findings", value: score.coverage },
    { key: "decision" as const, label: "Diagnosis and next steps", value: score.decision },
  ].filter((part): part is { key: SessionScorePart["key"]; label: string; value: number } => part.value !== null);
  const weight = parts.reduce((sum, part) => sum + PART_WEIGHT[part.key], 0);

  return parts.map((part) => {
    const max = weight === 0 ? 0 : (PART_WEIGHT[part.key] / weight) * 100;
    const result: SessionScorePart = { ...part, max: round(max), points: round((part.value / 100) * max) };

    if (part.key === "decision") {
      const halfMax = max / 2;
      result.halves = [
        { key: "diagnosis", label: "Diagnosis", points: round((score.diagnosis / 100) * halfMax), max: round(halfMax) },
        { key: "nextSteps", label: "Next steps", points: round((score.nextSteps / 100) * halfMax), max: round(halfMax) },
      ];
    }

    return result;
  });
}
