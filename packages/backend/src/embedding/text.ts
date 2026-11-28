import type { ChecklistItem } from "@app/shared";

interface RecordText {
  chiefComplaint: string;
  historyOfPresentIllness: string;
  diagnosis: string;
  topics: string[];
  preExistingConditions: string[];
  checklist: ChecklistItem[];
}

interface PersonaText {
  personalityTraits: string[];
  baselineEmotion: string;
  talkativeness: string;
  healthLiteracy: string;
  speechStyle: string;
  concerns: string[];
}

/**
 * What a record is medically about: diagnosis, topics, presentation and the
 * findings a student must uncover. Demographics and social details are left
 * out so the space groups cases by clinical pattern, not by patient.
 */
export function recordEmbeddingText(record: RecordText): string {
  return [
    `Diagnosis: ${record.diagnosis}.`,
    `Topics: ${record.topics.join(", ")}.`,
    `Complaint: ${record.chiefComplaint}`,
    record.historyOfPresentIllness,
    `Conditions: ${record.preExistingConditions.join(", ")}.`,
    `Findings: ${record.checklist.map((item) => item.finding).join("; ")}.`,
  ].join(" ");
}

/** How a persona behaves in conversation; carries no medical content. */
export function personaEmbeddingText(persona: PersonaText): string {
  return [
    `Personality: ${persona.personalityTraits.join(", ")}.`,
    `Emotion: ${persona.baselineEmotion}.`,
    `Talkativeness ${persona.talkativeness}, health literacy ${persona.healthLiteracy}.`,
    `Speech: ${persona.speechStyle}.`,
    `Concerns: ${persona.concerns.join("; ")}.`,
  ].join(" ");
}
