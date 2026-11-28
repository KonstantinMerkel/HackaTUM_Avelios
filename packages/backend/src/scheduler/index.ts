import type { Feedback, StudentProfile } from "@app/shared";

export interface SelectedPair {
  recordId: string;
  personaId: string;
}

/**
 * Reads the single local student profile, creating it with the default
 * scheduler state on first use. The profile row id is "local".
 */
export function getStudentProfile(): StudentProfile {
  throw new Error("getStudentProfile is not implemented");
}

/**
 * Placeholder selection: a random record combined with a persona that has not
 * been paired with it yet. The real implementation weights by weak topics and
 * skills; the contract stays the same.
 */
export function selectPair(profile: StudentProfile): SelectedPair {
  throw new Error("selectPair is not implemented");
}

/**
 * Folds a finished session's feedback into the scheduler state: seen pairs,
 * topic exposure, missed checklist categories and metric averages.
 */
export function updateProfileAfterFeedback(feedback: Feedback): StudentProfile {
  throw new Error("updateProfileAfterFeedback is not implemented");
}
