import { INVESTIGATIONS, type NewMedicalRecord, type RecordInvestigation } from "@app/shared";
import { z } from "zod";
import { getLlm } from "../llm/index.js";
import { cleanInvestigations, INVESTIGATIONS_TASK_MARKER } from "./investigations-data.js";
import { registerImportMockHandler } from "./mock.js";

export {
  cleanInvestigations,
  INVESTIGATIONS_TASK_MARKER,
  mockInvestigations,
} from "./investigations-data.js";

export const INVESTIGATIONS_SYSTEM_PROMPT = [
  INVESTIGATIONS_TASK_MARKER,
  "You write the investigation results for one simulated patient case used to train medical students.",
  "You get the case as JSON and a catalogue of tests with ids. Answer with one JSON object",
  '{"investigations": [{"testId": string, "result": string, "abnormal": boolean, "essential": boolean}]}.',
  "List every test whose result is abnormal or characteristic in this case, and every test the case",
  "essentially needs to confirm or rule out the diagnosis (essential: true). Usually 2 to 6 essential tests;",
  "always include vital signs. Normal results only appear for essential tests.",
  "Results are short and concrete, as on a lab or radiology report, with values and units where usual.",
  "They must match the case facts and the diagnosis and must not contradict the history.",
  "Never name the diagnosis in a result. Use only test ids from the catalogue. Return JSON only.",
].join(" ");

const InvestigationsResponseSchema = z.object({
  investigations: z.array(
    z.object({
      testId: z.string(),
      result: z.string().min(1),
      abnormal: z.boolean(),
      essential: z.boolean(),
    }),
  ),
});

function caseForPrompt(record: NewMedicalRecord): Record<string, unknown> {
  return {
    age: record.age,
    sex: record.sex,
    chiefComplaint: record.chiefComplaint,
    historyOfPresentIllness: record.historyOfPresentIllness,
    preExistingConditions: record.preExistingConditions,
    medication: record.medication,
    diagnosis: record.diagnosis,
    topics: record.topics,
  };
}

/**
 * Asks the extractor model for the significant and essential investigations
 * of a case. Unknown test ids are dropped; the deterministic mock answers
 * without a provider key.
 */
export async function generateInvestigations(
  record: NewMedicalRecord,
): Promise<RecordInvestigation[]> {
  if (process.env.LLM_MOCK === "1" || !process.env.GROQ_API_KEY) {
    registerImportMockHandler();
  }

  const catalogue = INVESTIGATIONS.map((test) => ({ id: test.id, name: test.name, group: test.group }));
  const response = await getLlm().json(
    [
      { role: "system", content: INVESTIGATIONS_SYSTEM_PROMPT },
      {
        role: "user",
        content: `CASE:\n${JSON.stringify(caseForPrompt(record), null, 2)}\n\nCATALOGUE:\n${JSON.stringify(catalogue)}`,
      },
    ],
    InvestigationsResponseSchema,
    { role: "extractor", temperature: 0, maxTokens: 2000 },
  );

  return cleanInvestigations(response.investigations);
}

/**
 * Fills investigations for a record that has none. A failure is logged and
 * leaves the record without investigations, so an import never fails on it:
 * every test then returns its filler result.
 */
export async function withInvestigations(record: NewMedicalRecord): Promise<NewMedicalRecord> {
  if (record.investigations.length > 0) {
    return record;
  }

  try {
    return { ...record, investigations: await generateInvestigations(record) };
  } catch (error) {
    console.warn(
      `[import] investigations could not be generated for "${record.chiefComplaint}"; all tests will return fillers`,
      error,
    );
    return record;
  }
}
