import type { MedicalRecord, Persona, Sex } from "@app/shared";
import { getLlm } from "../llm/index.js";
import { buildConcernsPrompt, concernPhrase } from "../runner/index.js";

const FEMALE_NAMES = [
  "Anna",
  "Clara",
  "Maria",
  "Helena",
  "Sophie",
  "Elena",
  "Julia",
  "Nora",
  "Lea",
  "Miriam",
];

const MALE_NAMES = [
  "Thomas",
  "Michael",
  "Daniel",
  "Lukas",
  "Martin",
  "Paul",
  "Jonas",
  "Andreas",
  "Stefan",
  "Felix",
];

const DIVERSE_NAMES = ["Alex", "Sam", "Robin", "Kim", "Noah", "Luca", "Mika", "Taylor"];

/** FNV-1a, used to derive stable per-session details from the session id. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}

export function patientNameFor(sessionId: string, sex: Sex): string {
  const names = sex === "female" ? FEMALE_NAMES : sex === "male" ? MALE_NAMES : DIVERSE_NAMES;
  const name = names[hashString(sessionId) % names.length];

  return name ?? names[0] ?? "Alex";
}

export function voiceFor(sex: Sex, age: number): string {
  const band = age < 40 ? "young" : age < 65 ? "middle" : "older";

  if (sex === "diverse") {
    return `neutral-${band}`;
  }

  return `${sex}-${band}`;
}

/** Hard limit is 1.5 times the case's expected duration, rounded up. */
export function hardLimitMinutesFor(expectedDurationMinutes: number): number {
  return Math.ceil(expectedDurationMinutes * 1.5);
}

function fallbackConcernsAttachment(record: MedicalRecord, persona: Persona): string {
  const concern = persona.concerns[0];

  if (!concern) {
    return `The patient has no particular worry beyond getting help for the ${record.chiefComplaint}.`;
  }

  return `The patient fears that the ${record.chiefComplaint} could mean ${concernPhrase(concern)}, so this topic makes them visibly worried.`;
}

/** Generates how the persona's concerns attach to the record's complaint. */
export async function generateConcernsAttachment(
  record: MedicalRecord,
  persona: Persona,
): Promise<string> {
  if (persona.concerns.length === 0) {
    return fallbackConcernsAttachment(record, persona);
  }

  try {
    const text = await getLlm().chat(
      [{ role: "system", content: buildConcernsPrompt(record, persona) }],
      { role: "runner", temperature: 0.4, maxTokens: 80 },
    );
    const trimmed = text.trim();

    if (trimmed) {
      return trimmed;
    }
  } catch (error) {
    console.error("[session] concerns attachment generation failed", error);
  }

  return fallbackConcernsAttachment(record, persona);
}
