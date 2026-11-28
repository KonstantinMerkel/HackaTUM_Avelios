import { z } from "zod";

export const INVESTIGATION_GROUPS = ["vitals", "exam", "bedside", "lab", "imaging"] as const;
export const InvestigationGroupSchema = z.enum(INVESTIGATION_GROUPS);
export type InvestigationGroup = z.infer<typeof InvestigationGroupSchema>;

export const INVESTIGATION_GROUP_LABELS: Record<InvestigationGroup, string> = {
  vitals: "Vital signs",
  exam: "Physical examination",
  bedside: "Bedside tests",
  lab: "Laboratory",
  imaging: "Imaging",
};

export interface InvestigationDefinition {
  id: string;
  name: string;
  group: InvestigationGroup;
  /** Virtual minutes added to the session clock when the test is ordered. */
  costMinutes: number;
  /** Result shown when the record stores nothing for this test (non-lab tests). */
  normalResult: string;
  /** Extra search words for the overlay. */
  keywords: string[];
}

/**
 * The fixed test catalogue. Students order only from this list, so the
 * catalogue never hints at what a case contains. Ids are stable: records and
 * stored sessions reference them.
 */
export const INVESTIGATIONS: readonly InvestigationDefinition[] = [
  {
    id: "vitals",
    name: "Vital signs",
    group: "vitals",
    costMinutes: 1,
    normalResult: "BP 124/78 mmHg, HR 76/min regular, RR 14/min, temperature 36.8 °C, SpO2 98% on room air.",
    keywords: ["blood pressure", "pulse", "heart rate", "temperature", "saturation", "spo2", "bp"],
  },
  {
    id: "exam-cardiovascular",
    name: "Cardiovascular examination",
    group: "exam",
    costMinutes: 2,
    normalResult: "Heart sounds normal, no murmurs, peripheral pulses palpable, no oedema.",
    keywords: ["heart", "auscultation", "murmur", "pulses", "cardiac"],
  },
  {
    id: "exam-respiratory",
    name: "Respiratory examination",
    group: "exam",
    costMinutes: 2,
    normalResult: "Vesicular breath sounds bilaterally, no added sounds, normal percussion.",
    keywords: ["lungs", "chest", "auscultation", "breath sounds", "wheeze"],
  },
  {
    id: "exam-abdominal",
    name: "Abdominal examination",
    group: "exam",
    costMinutes: 2,
    normalResult: "Abdomen soft and non-tender, no guarding, bowel sounds normal, no organomegaly.",
    keywords: ["abdomen", "belly", "palpation", "tenderness", "liver", "spleen"],
  },
  {
    id: "exam-neurological",
    name: "Neurological examination",
    group: "exam",
    costMinutes: 2,
    normalResult: "Alert and oriented, cranial nerves intact, power, tone, reflexes and sensation normal.",
    keywords: ["neuro", "reflexes", "cranial nerves", "power", "sensation", "gait"],
  },
  {
    id: "exam-musculoskeletal",
    name: "Musculoskeletal examination",
    group: "exam",
    costMinutes: 2,
    normalResult: "Full range of movement, no joint swelling or tenderness.",
    keywords: ["joints", "back", "spine", "range of motion", "msk"],
  },
  {
    id: "exam-skin",
    name: "Skin and lymph node examination",
    group: "exam",
    costMinutes: 1,
    normalResult: "Skin unremarkable, no rash, no palpable lymphadenopathy.",
    keywords: ["rash", "lymph nodes", "skin", "dermatology"],
  },
  {
    id: "exam-head-neck",
    name: "Head, ENT and eye examination",
    group: "exam",
    costMinutes: 1,
    normalResult: "Pupils equal and reactive, throat and ears unremarkable, neck supple, thyroid not enlarged.",
    keywords: ["ent", "throat", "ears", "eyes", "pupils", "neck", "thyroid"],
  },
  {
    id: "exam-pelvic",
    name: "Pelvic and genital examination",
    group: "exam",
    costMinutes: 2,
    normalResult: "Unremarkable.",
    keywords: ["gynaecological", "gynecological", "genital", "pelvic", "speculum", "rectal"],
  },
  {
    id: "ecg",
    name: "12-lead ECG",
    group: "bedside",
    costMinutes: 2,
    normalResult: "Sinus rhythm 76/min, normal axis, no ST changes.",
    keywords: ["ekg", "electrocardiogram", "rhythm", "st"],
  },
  {
    id: "glucose",
    name: "Capillary blood glucose",
    group: "bedside",
    costMinutes: 1,
    normalResult: "5.4 mmol/L (97 mg/dL).",
    keywords: ["sugar", "bm", "fingerstick"],
  },
  {
    id: "urine-dipstick",
    name: "Urine dipstick",
    group: "bedside",
    costMinutes: 1,
    normalResult: "No leukocytes, nitrite, blood, protein, glucose or ketones.",
    keywords: ["urinalysis", "urine", "nitrite", "leukocytes"],
  },
  {
    id: "pregnancy-test",
    name: "Urine pregnancy test",
    group: "bedside",
    costMinutes: 1,
    normalResult: "Negative.",
    keywords: ["hcg", "beta hcg", "pregnancy"],
  },
  {
    id: "blood-gas",
    name: "Blood gas analysis",
    group: "bedside",
    costMinutes: 3,
    normalResult: "pH 7.41, pCO2 5.2 kPa, pO2 12.1 kPa, HCO3 24 mmol/L, lactate 1.0 mmol/L.",
    keywords: ["abg", "vbg", "arterial", "lactate", "ph"],
  },
  {
    id: "peak-flow",
    name: "Peak expiratory flow",
    group: "bedside",
    costMinutes: 1,
    normalResult: "Within the predicted range.",
    keywords: ["pef", "spirometry", "peak flow"],
  },
  {
    id: "cbc",
    name: "Full blood count",
    group: "lab",
    costMinutes: 3,
    normalResult: "Normal.",
    keywords: ["blood count", "fbc", "haemoglobin", "hemoglobin", "white cells", "platelets", "leukocytes"],
  },
  {
    id: "crp",
    name: "C-reactive protein",
    group: "lab",
    costMinutes: 3,
    normalResult: "Normal.",
    keywords: ["inflammation", "crp", "infection markers"],
  },
  {
    id: "electrolytes",
    name: "Electrolytes and renal function",
    group: "lab",
    costMinutes: 3,
    normalResult: "Normal.",
    keywords: ["sodium", "potassium", "creatinine", "urea", "kidney", "u&e"],
  },
  {
    id: "liver",
    name: "Liver function tests",
    group: "lab",
    costMinutes: 3,
    normalResult: "Normal.",
    keywords: ["lft", "bilirubin", "alt", "ast", "transaminases"],
  },
  {
    id: "troponin",
    name: "High-sensitivity troponin",
    group: "lab",
    costMinutes: 4,
    normalResult: "Normal.",
    keywords: ["cardiac markers", "hs-troponin", "myocardial"],
  },
  {
    id: "d-dimer",
    name: "D-dimer",
    group: "lab",
    costMinutes: 3,
    normalResult: "Normal.",
    keywords: ["thrombosis", "embolism", "clot"],
  },
  {
    id: "coagulation",
    name: "Coagulation screen",
    group: "lab",
    costMinutes: 3,
    normalResult: "Normal.",
    keywords: ["inr", "ptt", "aptt", "clotting"],
  },
  {
    id: "lipase",
    name: "Lipase",
    group: "lab",
    costMinutes: 3,
    normalResult: "Normal.",
    keywords: ["pancreas", "amylase"],
  },
  {
    id: "thyroid",
    name: "Thyroid function (TSH)",
    group: "lab",
    costMinutes: 4,
    normalResult: "Normal.",
    keywords: ["tsh", "t4", "thyroid"],
  },
  {
    id: "xray-chest",
    name: "Chest X-ray",
    group: "imaging",
    costMinutes: 4,
    normalResult: "No acute cardiopulmonary abnormality.",
    keywords: ["cxr", "radiograph", "x-ray", "xray", "lungs"],
  },
  {
    id: "ultrasound-abdomen",
    name: "Abdominal ultrasound",
    group: "imaging",
    costMinutes: 5,
    normalResult: "No abnormality of the liver, gallbladder, kidneys or free fluid.",
    keywords: ["sonography", "us", "ultrasound", "fast", "gallbladder", "pelvic ultrasound", "transvaginal"],
  },
  {
    id: "echocardiography",
    name: "Echocardiography",
    group: "imaging",
    costMinutes: 6,
    normalResult: "Normal left ventricular size and function, no valve disease, no pericardial effusion.",
    keywords: ["echo", "tte", "heart ultrasound"],
  },
  {
    id: "ct-head",
    name: "CT head",
    group: "imaging",
    costMinutes: 8,
    normalResult: "No intracranial haemorrhage, mass or acute infarct.",
    keywords: ["cct", "brain", "computed tomography"],
  },
  {
    id: "ct-chest",
    name: "CT chest / CT pulmonary angiography",
    group: "imaging",
    costMinutes: 8,
    normalResult: "No pulmonary embolism, no consolidation, no aortic pathology.",
    keywords: ["ctpa", "computed tomography", "embolism", "aorta"],
  },
  {
    id: "ct-abdomen",
    name: "CT abdomen and pelvis",
    group: "imaging",
    costMinutes: 8,
    normalResult: "No acute abdominal pathology.",
    keywords: ["computed tomography", "appendix", "bowel"],
  },
];

export const INVESTIGATION_IDS = INVESTIGATIONS.map((test) => test.id);

const BY_ID = new Map(INVESTIGATIONS.map((test) => [test.id, test]));

export function findInvestigation(testId: string): InvestigationDefinition | undefined {
  return BY_ID.get(testId);
}

/** True for catalogue ids; records and order requests are validated with it. */
export function isInvestigationId(testId: string): boolean {
  return BY_ID.has(testId);
}

/**
 * One significant or essential investigation of a case, stored on the record.
 * Tests the record does not list return a filler result.
 */
export const RecordInvestigationSchema = z.object({
  testId: z.string().refine(isInvestigationId, { message: "Unknown investigation id" }),
  result: z.string().min(1),
  abnormal: z.boolean(),
  /** The case needs this test; missing it is listed in the feedback. */
  essential: z.boolean(),
});
export type RecordInvestigation = z.infer<typeof RecordInvestigationSchema>;

/** A test ordered in a session. `orderedAtMs` is relative to the session start. */
export const OrderedInvestigationSchema = z.object({
  id: z.string(),
  testId: z.string(),
  name: z.string(),
  group: InvestigationGroupSchema,
  result: z.string(),
  costMinutes: z.number().int().nonnegative(),
  orderedAtMs: z.number().int().nonnegative(),
});
export type OrderedInvestigation = z.infer<typeof OrderedInvestigationSchema>;

export const OrderInvestigationRequestSchema = z.object({
  testId: z.string().min(1),
});
export type OrderInvestigationRequest = z.infer<typeof OrderInvestigationRequestSchema>;

const LAB_FILLERS = ["Normal", "Slightly elevated", "Slightly low"] as const;

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}

/**
 * The result of a test the record does not list. Labs get a deterministic pick
 * per session and test (about 80% normal, 10% each slightly high or low) so a
 * slight deviation carries no information; other tests read their normal
 * finding.
 */
export function fillerResult(test: InvestigationDefinition, seed: string): string {
  if (test.group !== "lab") {
    return test.normalResult;
  }

  const roll = fnv1a(`${seed}:${test.id}`) % 10;
  const value = roll === 8 ? LAB_FILLERS[1] : roll === 9 ? LAB_FILLERS[2] : LAB_FILLERS[0];

  return `${value}.`;
}

/** Total virtual minutes of the essential tests; added to the expected duration. */
export function essentialCostMinutes(investigations: readonly RecordInvestigation[]): number {
  return investigations
    .filter((entry) => entry.essential)
    .reduce((sum, entry) => sum + (findInvestigation(entry.testId)?.costMinutes ?? 0), 0);
}

export const InvestigationVerdictSchema = z.enum([
  "essential",
  "abnormal",
  "indicated",
  "defensible",
  "unnecessary",
]);
export type InvestigationVerdict = z.infer<typeof InvestigationVerdictSchema>;

export const OrderedInvestigationFeedbackSchema = OrderedInvestigationSchema.omit({ id: true }).extend({
  abnormal: z.boolean(),
  essential: z.boolean(),
  verdict: InvestigationVerdictSchema,
  reason: z.string(),
  /** The judgement could not be made with confidence. */
  uncertain: z.boolean().optional(),
});
export type OrderedInvestigationFeedback = z.infer<typeof OrderedInvestigationFeedbackSchema>;

export const MissedInvestigationSchema = z.object({
  testId: z.string(),
  name: z.string(),
  group: InvestigationGroupSchema,
  result: z.string(),
  abnormal: z.boolean(),
  costMinutes: z.number().int().nonnegative(),
});
export type MissedInvestigation = z.infer<typeof MissedInvestigationSchema>;

export const InvestigationsFeedbackSchema = z.object({
  ordered: z.array(OrderedInvestigationFeedbackSchema),
  missed: z.array(MissedInvestigationSchema),
  /** Virtual minutes of all ordered tests. */
  penaltyMinutes: z.number().int().nonnegative(),
  /** Virtual minutes of the tests judged unnecessary. */
  unnecessaryMinutes: z.number().int().nonnegative(),
});
export type InvestigationsFeedback = z.infer<typeof InvestigationsFeedbackSchema>;
