import { NewMedicalRecordSchema, ORGAN_SYSTEMS, type NewMedicalRecord } from "@app/shared";
import { getLlm, type LlmMessage } from "../llm/index.js";
import { CaseImportError } from "./errors.js";
import { registerImportMockHandler } from "./mock.js";

export const EXTRACTOR_SYSTEM_PROMPT = [
  "You convert a pseudonymised medical case file into one JSON object.",
  "Use only facts that appear in the text. Never invent identifiers or dates.",
  "Required fields: source, age, sex (male|female|diverse), chiefComplaint,",
  "historyOfPresentIllness, preExistingConditions, medication, allergies,",
  "familyHistory, socialHistory, diagnosis, topics, complexity (low|medium|high),",
  "expectedDurationMinutes, hardLimitMinutes, briefing, checklist.",
  "Every checklist item has id, category and finding. Categories must be one of",
  "current complaint, pre-existing conditions, medication, allergies, family history,",
  "social history, gynecological/reproductive, review of systems.",
  `Topics must include at least one organ system, written exactly as one of: ${ORGAN_SYSTEMS.join(", ")}.`,
  "Further topics may name the specialty and the presenting symptom.",
  "Return JSON only.",
].join(" ");

/**
 * Fallback for case files whose labelled sections cannot be parsed. The text has
 * already been pseudonymised by the caller.
 */
export async function extractRecordWithLlm(
  text: string,
  source: string,
): Promise<NewMedicalRecord> {
  // In mock mode this keeps the deterministic extractor handler registered even
  // if a test cleared the mock registry.
  if (process.env.LLM_MOCK === "1" || !process.env.GROQ_API_KEY) {
    registerImportMockHandler();
  }

  const messages: LlmMessage[] = [
    { role: "system", content: EXTRACTOR_SYSTEM_PROMPT },
    { role: "user", content: `SOURCE: ${source}\n---\n${text}` },
  ];

  try {
    const record = await getLlm().json(messages, NewMedicalRecordSchema, {
      role: "extractor",
      temperature: 0,
      maxTokens: 3000,
    });

    return { ...record, source };
  } catch (error) {
    throw new CaseImportError(
      `The case file is not in the expected format and LLM extraction failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }
}
