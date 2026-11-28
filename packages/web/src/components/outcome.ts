import type { SessionOutcome } from "@app/shared";

/** Status colours (fixed across themes); a missing diagnosis counts as incorrect. */
export const OUTCOME_COLOR: Record<SessionOutcome, string> = {
  correct: "var(--outcome-correct)",
  partial: "var(--outcome-partial)",
  incorrect: "var(--outcome-incorrect)",
  missing: "var(--outcome-incorrect)",
};

/** One-line form for tight spots such as the feedback score tile. */
export const OUTCOME_SHORT_LABEL: Record<SessionOutcome, string> = {
  correct: "Diagnosis correct",
  partial: "Diagnosis partly correct",
  incorrect: "Diagnosis incorrect",
  missing: "No diagnosis given",
};

export const OUTCOME_LABEL: Record<SessionOutcome, string> = {
  correct: "Diagnosis correct",
  partial: "Diagnosis partly correct",
  incorrect: "Diagnosis incorrect",
  missing: "No diagnosis given (counts as incorrect)",
};
