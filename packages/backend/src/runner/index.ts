import type { MedicalRecord, Persona, Session, Utterance } from "@app/shared";

export interface PatientTurnInput {
  record: MedicalRecord;
  persona: Persona;
  session: Session;
  /** Prior turns, oldest first. Does not include `studentMessage`. */
  history: Utterance[];
  studentMessage: string;
}

/**
 * Builds the system prompt for the patient runner: exactly one medical record,
 * one persona and the session-specific generated details. The runner may only
 * state facts from the record and must stay within the persona.
 */
export function buildRunnerPrompt(
  record: MedicalRecord,
  persona: Persona,
  session: Session,
): string {
  throw new Error("buildRunnerPrompt is not implemented");
}

/**
 * Produces the patient's next reply as a token stream. Uses the runner role of
 * the LLM client; callers are responsible for persisting the utterance.
 */
export async function* runPatientTurn(input: PatientTurnInput): AsyncIterable<string> {
  throw new Error("runPatientTurn is not implemented");
}
