import { z } from "zod";

/**
 * How a finished session ended diagnostically. A session without a suspected
 * diagnosis (skipped, or ended by the time limit) is "missing" and is scored
 * like "incorrect", so skipping is never the safer choice.
 */
export const SessionOutcomeSchema = z.enum(["correct", "partial", "incorrect", "missing"]);
export type SessionOutcome = z.infer<typeof SessionOutcomeSchema>;

/** Share of each component in the session score. */
export const SESSION_SCORE_WEIGHTS = {
  skills: 0.4,
  coverage: 0.3,
  diagnosis: 0.3,
} as const;

/** Diagnosis points per outcome. */
export const DIAGNOSIS_POINTS: Record<SessionOutcome, number> = {
  correct: 100,
  partial: 50,
  incorrect: 0,
  missing: 0,
};

export const SessionScoreSchema = z.object({
  /** Weighted total, 0 to 100. */
  total: z.number().min(0).max(100),
  outcome: SessionOutcomeSchema,
  /** Average of the scored communication metrics, null when none was scored. */
  skills: z.number().min(0).max(100).nullable(),
  /** Share of checklist items covered, null for an empty checklist. */
  coverage: z.number().min(0).max(100).nullable(),
  diagnosis: z.number().min(0).max(100),
  /**
   * Clinical part (coverage and diagnosis only), used for record topics in
   * case selection. Communication skills are trained by personas, so they do
   * not steer which clinical area comes next.
   */
  clinical: z.number().min(0).max(100),
});
export type SessionScore = z.infer<typeof SessionScoreSchema>;

/** The fields of feedback the score depends on. */
export interface SessionScoreInput {
  metrics: { score: number | null }[];
  checklist: { covered: boolean }[];
  diagnosis: { match: "correct" | "partial" | "incorrect" } | null;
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

/**
 * The single definition of a session's score. Evaluation stores it with the
 * feedback; readers of older feedback call this as a fallback.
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

  return {
    total: round(
      weighted([
        { value: skills, weight: SESSION_SCORE_WEIGHTS.skills },
        { value: coverage, weight: SESSION_SCORE_WEIGHTS.coverage },
        { value: diagnosis, weight: SESSION_SCORE_WEIGHTS.diagnosis },
      ]),
    ),
    outcome,
    skills: skills === null ? null : round(skills),
    coverage: coverage === null ? null : round(coverage),
    diagnosis,
    clinical: round(
      weighted([
        { value: coverage, weight: SESSION_SCORE_WEIGHTS.coverage },
        { value: diagnosis, weight: SESSION_SCORE_WEIGHTS.diagnosis },
      ]),
    ),
  };
}

/** Stored score when present, otherwise computed (feedback saved before scores existed). */
export function sessionScoreOf(feedback: SessionScoreInput & { score?: SessionScore | undefined }): SessionScore {
  return feedback.score ?? computeSessionScore(feedback);
}

export interface SessionScorePart {
  key: "skills" | "coverage" | "diagnosis";
  label: string;
  /** Points this part contributes to the total. */
  points: number;
  /** Points this part could contribute; parts that do not apply drop out and the rest scale up. */
  max: number;
  /** The part's own value, 0 to 100. */
  value: number;
}

/**
 * The total split into the points each part contributed, e.g. diagnosis 0/30,
 * checklist 21/30, skills 26/40. The points add up to the total.
 */
export function sessionScoreParts(score: SessionScore): SessionScorePart[] {
  const parts = [
    { key: "skills" as const, label: "Communication", value: score.skills },
    { key: "coverage" as const, label: "Checklist findings", value: score.coverage },
    { key: "diagnosis" as const, label: "Diagnosis", value: score.diagnosis },
  ].filter((part): part is { key: SessionScorePart["key"]; label: string; value: number } => part.value !== null);
  const weight = parts.reduce((sum, part) => sum + SESSION_SCORE_WEIGHTS[part.key], 0);

  return parts.map((part) => {
    const max = weight === 0 ? 0 : (SESSION_SCORE_WEIGHTS[part.key] / weight) * 100;
    return { ...part, max: round(max), points: round((part.value / 100) * max) };
  });
}
