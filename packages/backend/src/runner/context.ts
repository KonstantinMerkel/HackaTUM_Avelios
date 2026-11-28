import type {
  HealthLiteracy,
  MedicalRecord,
  Persona,
  Session,
  Sex,
  Talkativeness,
} from "@app/shared";

/**
 * Delimiters around the machine-readable case data embedded in the runner
 * prompt. The prompt stays readable for a real model, and the deterministic
 * mock can extract the same facts without a second source of truth.
 */
export const PATIENT_CONTEXT_START = "<<<PATIENT_CONTEXT";
export const PATIENT_CONTEXT_END = "PATIENT_CONTEXT>>>";

/** Marks a completion that writes the concerns attachment for a session. */
export const CONCERNS_TASK_MARKER = "<<<CONCERNS_TASK>>>";

export interface PatientPersonaContext {
  personalityTraits: string[];
  baselineEmotion: string;
  talkativeness: Talkativeness;
  healthLiteracy: HealthLiteracy;
  speechStyle: string;
  concerns: string[];
}

export interface PatientContext {
  patientName: string;
  age: number;
  sex: Sex;
  chiefComplaint: string;
  historyOfPresentIllness: string;
  preExistingConditions: string[];
  medication: string[];
  allergies: string[];
  familyHistory: string[];
  socialHistory: string[];
  checklist: Array<{ category: string; finding: string }>;
  concernsAttachment: string;
  persona: PatientPersonaContext;
}

export function buildPatientContext(
  record: MedicalRecord,
  persona: Persona,
  session: Session,
): PatientContext {
  return {
    patientName: session.patientName,
    age: record.age,
    sex: record.sex,
    chiefComplaint: record.chiefComplaint,
    historyOfPresentIllness: record.historyOfPresentIllness,
    preExistingConditions: record.preExistingConditions,
    medication: record.medication,
    allergies: record.allergies,
    familyHistory: record.familyHistory,
    socialHistory: record.socialHistory,
    checklist: record.checklist.map(({ category, finding }) => ({ category, finding })),
    concernsAttachment: session.concernsAttachment,
    persona: {
      personalityTraits: persona.personalityTraits,
      baselineEmotion: persona.baselineEmotion,
      talkativeness: persona.talkativeness,
      healthLiteracy: persona.healthLiteracy,
      speechStyle: persona.speechStyle,
      concerns: persona.concerns,
    },
  };
}

export function serializePatientContext(context: PatientContext): string {
  return `${PATIENT_CONTEXT_START}\n${JSON.stringify(context, null, 2)}\n${PATIENT_CONTEXT_END}`;
}

/** Extracts the structured case data from a runner system prompt. */
export function parsePatientContext(text: string): PatientContext | undefined {
  const start = text.indexOf(PATIENT_CONTEXT_START);

  if (start === -1) {
    return undefined;
  }

  const end = text.indexOf(PATIENT_CONTEXT_END, start + PATIENT_CONTEXT_START.length);

  if (end === -1) {
    return undefined;
  }

  const raw = text.slice(start + PATIENT_CONTEXT_START.length, end).trim();

  try {
    const value = JSON.parse(raw) as PatientContext;

    if (typeof value.chiefComplaint !== "string" || typeof value.persona !== "object") {
      return undefined;
    }

    return value;
  } catch {
    return undefined;
  }
}

/**
 * Turns a persona concern such as "fear of cancer" into a clause that can be
 * used in a sentence: "cancer".
 */
export function concernPhrase(concern: string): string {
  const trimmed = concern.trim().replace(/[.!]+$/, "");
  const stripped = trimmed.replace(
    /^(fear of|afraid of|scared of|worried about|worry about|fear that|afraid that|worried that|scared that)\s+/i,
    "",
  );

  return stripped || trimmed;
}
