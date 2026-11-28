import type { DecisionLevel, SessionOutcome, SessionScore } from "@app/shared";

/**
 * Status colours (fixed across themes) for the clinical decision: diagnosis
 * and next steps together. Empty fields count as 0, so they pull towards red.
 */
export const DECISION_COLOR: Record<DecisionLevel, string> = {
  good: "var(--outcome-correct)",
  mixed: "var(--outcome-partial)",
  poor: "var(--outcome-incorrect)",
};

export const DECISION_LABEL: Record<DecisionLevel, string> = {
  good: "Clinical decision good",
  mixed: "Clinical decision partly right",
  poor: "Clinical decision poor or missing",
};

/** Diagnosis part in short form. */
export const OUTCOME_SHORT_LABEL: Record<SessionOutcome, string> = {
  correct: "Diagnosis correct",
  partial: "Diagnosis partly correct",
  incorrect: "Diagnosis incorrect",
  missing: "No diagnosis",
};

export const OUTCOME_LABEL: Record<SessionOutcome, string> = {
  correct: "Diagnosis correct",
  partial: "Diagnosis partly correct",
  incorrect: "Diagnosis incorrect",
  missing: "No diagnosis given (counts as incorrect)",
};

/** Next-steps part in short form, from its value (0 to 100). */
export function nextStepsShortLabel(value: number): string {
  if (value === 0) {
    return "no next steps";
  }
  if (value >= 100) {
    return "next steps right";
  }
  return value >= 50 ? "next steps partly right" : "next steps weak";
}

/** One line covering both halves of the decision, e.g. "Diagnosis correct, next steps weak". */
export function decisionSummary(score: SessionScore): string {
  return `${OUTCOME_SHORT_LABEL[score.outcome]}, ${nextStepsShortLabel(score.nextSteps)}`;
}
