import {
  findInvestigation,
  isInvestigationId,
  RecordInvestigationSchema,
  type RecordInvestigation,
} from "@app/shared";
import { normaliseText } from "./hash.js";

/** Marks an extractor completion that writes investigations, not a record. */
export const INVESTIGATIONS_TASK_MARKER = "<<<INVESTIGATIONS_TASK>>>";

/** Drops unknown ids and duplicates and trims results, keeping the first entry per test. */
export function cleanInvestigations(
  entries: ReadonlyArray<{ testId: string; result: string; abnormal: boolean; essential: boolean }>,
): RecordInvestigation[] {
  const seen = new Set<string>();
  const result: RecordInvestigation[] = [];

  for (const entry of entries) {
    const testId = entry.testId.trim();
    const text = normaliseText(entry.result);

    if (!isInvestigationId(testId) || seen.has(testId) || !text) {
      continue;
    }

    seen.add(testId);
    result.push(
      RecordInvestigationSchema.parse({
        testId,
        result: text,
        abnormal: entry.abnormal,
        essential: entry.essential,
      }),
    );
  }

  return result;
}

interface MockRule {
  pattern: RegExp;
  entries: Array<Omit<RecordInvestigation, "essential"> & { essential?: boolean }>;
}

/** Keyword rules for the deterministic mock; enough to exercise every path. */
const MOCK_RULES: MockRule[] = [
  {
    pattern: /myocard|coronary|angina|stemi|acute coronary|chest pain/,
    entries: [
      { testId: "ecg", result: "Sinus rhythm 98/min, ST elevation in II, III and aVF.", abnormal: true },
      { testId: "troponin", result: "Markedly elevated (2400 ng/L).", abnormal: true },
      { testId: "exam-cardiovascular", result: "Heart sounds normal, no murmurs, cool and sweaty skin.", abnormal: true },
    ],
  },
  {
    pattern: /asthma/,
    entries: [
      { testId: "exam-respiratory", result: "Widespread expiratory wheeze, prolonged expiration.", abnormal: true },
      { testId: "peak-flow", result: "45% of predicted.", abnormal: true },
    ],
  },
  {
    pattern: /copd|pneumon|bronch/,
    entries: [
      { testId: "exam-respiratory", result: "Coarse crackles at the right base, reduced air entry.", abnormal: true },
      { testId: "xray-chest", result: "Right lower lobe consolidation.", abnormal: true },
      { testId: "crp", result: "Elevated (148 mg/L).", abnormal: true, essential: false },
    ],
  },
  {
    pattern: /ectopic|pregnan/,
    entries: [
      { testId: "pregnancy-test", result: "Positive.", abnormal: true },
      { testId: "ultrasound-abdomen", result: "No intrauterine gestational sac, free fluid in the pouch of Douglas.", abnormal: true },
      { testId: "exam-abdominal", result: "Lower abdominal tenderness with guarding on the left.", abnormal: true },
      { testId: "cbc", result: "Haemoglobin slightly low (11.2 g/dL).", abnormal: true, essential: false },
    ],
  },
  {
    pattern: /append|cholecyst|pancrea|gastr|bowel|abdominal/,
    entries: [
      { testId: "exam-abdominal", result: "Localised tenderness with guarding.", abnormal: true },
      { testId: "crp", result: "Elevated (86 mg/L).", abnormal: true, essential: false },
      { testId: "ultrasound-abdomen", result: "Localised inflammatory changes with a small amount of free fluid.", abnormal: true },
    ],
  },
  {
    pattern: /stroke|ischaemic attack|hemipar/,
    entries: [
      { testId: "exam-neurological", result: "Left-sided arm and leg weakness, left facial droop.", abnormal: true },
      { testId: "ct-head", result: "No haemorrhage; early ischaemic changes in the right MCA territory.", abnormal: true },
    ],
  },
  {
    pattern: /diabet|hyperglyc|ketoac|hypoglyc/,
    entries: [{ testId: "glucose", result: "22.4 mmol/L (403 mg/dL).", abnormal: true }],
  },
  {
    pattern: /urinary|cystitis|pyelo/,
    entries: [{ testId: "urine-dipstick", result: "Leukocytes +++, nitrite positive, blood +.", abnormal: true }],
  },
  {
    pattern: /thyro/,
    entries: [{ testId: "thyroid", result: "TSH suppressed (<0.01 mU/L), free T4 raised.", abnormal: true }],
  },
  {
    pattern: /embol|thrombos/,
    entries: [
      { testId: "d-dimer", result: "Elevated (3.2 mg/L FEU).", abnormal: true },
      { testId: "ct-chest", result: "Filling defects in the segmental pulmonary arteries on both sides.", abnormal: true },
    ],
  },
];

/**
 * Deterministic investigations for the mock extractor: vital signs always,
 * plus the tests matched by diagnosis and topic keywords.
 */
export function mockInvestigations(record: {
  diagnosis?: unknown;
  topics?: unknown;
  chiefComplaint?: unknown;
}): RecordInvestigation[] {
  const text = [
    typeof record.diagnosis === "string" ? record.diagnosis : "",
    Array.isArray(record.topics) ? record.topics.join(" ") : "",
    typeof record.chiefComplaint === "string" ? record.chiefComplaint : "",
  ]
    .join(" ")
    .toLowerCase();

  const entries: RecordInvestigation[] = [
    {
      testId: "vitals",
      result: findInvestigation("vitals")?.normalResult ?? "Normal.",
      abnormal: false,
      essential: true,
    },
  ];

  for (const rule of MOCK_RULES) {
    if (!rule.pattern.test(text)) {
      continue;
    }

    for (const entry of rule.entries) {
      entries.push({ ...entry, essential: entry.essential ?? true });
    }
  }

  return cleanInvestigations(entries);
}
