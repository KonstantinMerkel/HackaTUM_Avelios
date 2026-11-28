import type { ChecklistItem, Feedback, MedicalRecord } from "@app/shared";

/**
 * Standard history questions for every session, filtered by the record's
 * demographics (for example the contraceptive pill and possible pregnancy for
 * female patients of childbearing age). Uses the shared CHECKLIST_CATEGORIES.
 */
export function standardChecklist(record: MedicalRecord): ChecklistItem[] {
  throw new Error("standardChecklist is not implemented");
}

/**
 * Scores a finished session and persists the result in the feedback table.
 * Should be safe to call twice for the same session.
 */
export async function evaluateSession(sessionId: string): Promise<Feedback> {
  throw new Error("evaluateSession is not implemented");
}

/** Reads persisted feedback, or undefined if the session has not been scored. */
export function getFeedback(sessionId: string): Feedback | undefined {
  throw new Error("getFeedback is not implemented");
}
