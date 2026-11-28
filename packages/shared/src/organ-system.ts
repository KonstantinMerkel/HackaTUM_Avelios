import { z } from "zod";

/**
 * Broad organ systems, the default way to scope a patient set. They are coarse
 * on purpose: a record's detailed topics can name the diagnosis ("myocardial
 * infarction"), a system ("Cardiovascular") cannot.
 */
export const ORGAN_SYSTEMS = [
  "Cardiovascular",
  "Respiratory",
  "Gastrointestinal and hepatic",
  "Renal and urological",
  "Neurological",
  "Psychiatric",
  "Musculoskeletal and rheumatological",
  "Endocrine and metabolic",
  "Haematological and oncological",
  "Infectious disease",
  "Dermatological",
  "ENT and eye",
  "Reproductive and obstetric",
  "General and multisystem",
] as const;

export const OrganSystemSchema = z.enum(ORGAN_SYSTEMS);
export type OrganSystem = z.infer<typeof OrganSystemSchema>;

/** Assigned only when no topic maps to a specific system. */
export const GENERAL_SYSTEM: OrganSystem = "General and multisystem";

const SYSTEMS_BY_TOPIC: Record<string, readonly OrganSystem[]> = {
  // Cardiovascular
  cardiology: ["Cardiovascular"],
  "acute chest pain": ["Cardiovascular"],
  "chest pain": ["Cardiovascular"],
  arrhythmia: ["Cardiovascular"],
  "coronary artery disease": ["Cardiovascular"],
  endocarditis: ["Cardiovascular", "Infectious disease"],
  "heart failure": ["Cardiovascular"],
  hypertension: ["Cardiovascular"],
  "myocardial infarction": ["Cardiovascular"],
  palpitations: ["Cardiovascular"],
  syncope: ["Cardiovascular"],
  "valvular heart disease": ["Cardiovascular"],
  "vascular emergency": ["Cardiovascular"],
  "venous thromboembolism": ["Cardiovascular"],

  // Respiratory
  pulmonology: ["Respiratory"],
  asthma: ["Respiratory"],
  "chronic cough": ["Respiratory"],
  copd: ["Respiratory"],
  dyspnoea: ["Respiratory"],
  haemoptysis: ["Respiratory"],
  wheeze: ["Respiratory"],

  // Gastrointestinal and hepatic
  gastroenterology: ["Gastrointestinal and hepatic"],
  hepatology: ["Gastrointestinal and hepatic"],
  "acute abdominal pain": ["Gastrointestinal and hepatic"],
  "chronic abdominal pain": ["Gastrointestinal and hepatic"],
  "biliary disease": ["Gastrointestinal and hepatic"],
  "chronic diarrhoea": ["Gastrointestinal and hepatic"],
  diarrhoea: ["Gastrointestinal and hepatic"],
  dyspepsia: ["Gastrointestinal and hepatic"],
  "gastrointestinal bleeding": ["Gastrointestinal and hepatic"],
  "inflammatory bowel disease": ["Gastrointestinal and hepatic"],
  "irritable bowel syndrome": ["Gastrointestinal and hepatic"],
  jaundice: ["Gastrointestinal and hepatic"],
  pancreatitis: ["Gastrointestinal and hepatic"],
  vomiting: ["Gastrointestinal and hepatic"],

  // Renal and urological
  nephrology: ["Renal and urological"],
  urology: ["Renal and urological"],
  "acute kidney injury": ["Renal and urological"],
  "acute scrotal pain": ["Renal and urological"],
  "benign prostatic hyperplasia": ["Renal and urological"],
  haematuria: ["Renal and urological"],
  "lower urinary tract symptoms": ["Renal and urological"],
  "renal colic": ["Renal and urological"],
  "urinary tract infection": ["Renal and urological", "Infectious disease"],
  "electrolyte disorder": ["Renal and urological", "Endocrine and metabolic"],

  // Neurological
  neurology: ["Neurological"],
  confusion: ["Neurological"],
  "demyelinating disease": ["Neurological"],
  "facial weakness": ["Neurological"],
  "focal neurological deficit": ["Neurological"],
  "hand numbness": ["Neurological"],
  headache: ["Neurological"],
  "loss of consciousness": ["Neurological"],
  "memory loss": ["Neurological"],
  meningitis: ["Neurological", "Infectious disease"],
  migraine: ["Neurological"],
  "movement disorder": ["Neurological"],
  "neurological emergency": ["Neurological"],
  radiculopathy: ["Neurological", "Musculoskeletal and rheumatological"],
  seizure: ["Neurological"],
  stroke: ["Neurological"],
  tremor: ["Neurological"],
  vertigo: ["Neurological", "ENT and eye"],

  // Psychiatric
  psychiatry: ["Psychiatric"],
  anxiety: ["Psychiatric"],
  depression: ["Psychiatric"],
  "eating disorder": ["Psychiatric"],
  insomnia: ["Psychiatric"],
  "low mood": ["Psychiatric"],
  "mood disorder": ["Psychiatric"],
  "panic attack": ["Psychiatric"],
  psychosis: ["Psychiatric"],
  "self-harm": ["Psychiatric"],
  "sleep disturbance": ["Psychiatric"],
  "substance misuse": ["Psychiatric"],
  withdrawal: ["Psychiatric"],

  // Musculoskeletal and rheumatological
  musculoskeletal: ["Musculoskeletal and rheumatological"],
  rheumatology: ["Musculoskeletal and rheumatological"],
  "autoimmune disease": ["Musculoskeletal and rheumatological"],
  "inflammatory arthritis": ["Musculoskeletal and rheumatological"],
  "joint pain": ["Musculoskeletal and rheumatological"],
  "knee pain": ["Musculoskeletal and rheumatological"],
  "low back pain": ["Musculoskeletal and rheumatological"],
  osteoarthritis: ["Musculoskeletal and rheumatological"],
  trauma: ["Musculoskeletal and rheumatological"],

  // Endocrine and metabolic
  endocrinology: ["Endocrine and metabolic"],
  diabetes: ["Endocrine and metabolic"],
  "metabolic emergency": ["Endocrine and metabolic"],
  polyuria: ["Endocrine and metabolic", "Renal and urological"],
  "thyroid disease": ["Endocrine and metabolic"],
  "weight gain": ["Endocrine and metabolic"],

  // Haematological and oncological
  haematology: ["Haematological and oncological"],
  oncology: ["Haematological and oncological"],
  anaemia: ["Haematological and oncological"],
  bruising: ["Haematological and oncological"],
  lymphadenopathy: ["Haematological and oncological"],

  // Infectious disease
  "infectious disease": ["Infectious disease"],
  fever: ["Infectious disease"],
  infection: ["Infectious disease"],
  sepsis: ["Infectious disease"],
  "travel medicine": ["Infectious disease"],
  "skin infection": ["Infectious disease", "Dermatological"],
  "sore throat": ["Infectious disease", "ENT and eye"],
  "sexual health": ["Infectious disease", "Reproductive and obstetric"],

  // Dermatological
  dermatology: ["Dermatological"],
  rash: ["Dermatological"],
  "skin lesion": ["Dermatological"],

  // ENT and eye
  ent: ["ENT and eye"],
  ophthalmology: ["ENT and eye"],
  "ear pain": ["ENT and eye"],
  "eye pain": ["ENT and eye"],
  "hearing loss": ["ENT and eye"],
  "vision loss": ["ENT and eye"],
  "visual loss": ["ENT and eye"],

  // Reproductive and obstetric
  gynecology: ["Reproductive and obstetric"],
  gynaecology: ["Reproductive and obstetric"],
  obstetrics: ["Reproductive and obstetric"],
  dysmenorrhoea: ["Reproductive and obstetric"],
  menopause: ["Reproductive and obstetric"],
  "ovarian torsion": ["Reproductive and obstetric"],
  "pelvic pain": ["Reproductive and obstetric"],
  "postmenopausal bleeding": ["Reproductive and obstetric"],
  pregnancy: ["Reproductive and obstetric"],
};

/**
 * Topics that carry no system of their own: populations, settings and
 * unspecific complaints. A record with only these lands in the general system.
 */
const SYSTEMLESS_TOPICS = new Set([
  "geriatrics",
  "paediatrics",
  "pediatrics",
  "surgery",
  "emergency medicine",
  "chronic disease",
  "chronic pain",
  "pain",
  "acute pain",
  "falls",
  "fatigue",
  "polypharmacy",
  "toxicology",
  "weight loss",
  "allergy",
  "sleep medicine",
]);

function normaliseTopic(topic: string): string {
  return topic.trim().toLowerCase();
}

/** Topics the curated map knows, either with a system or as deliberately systemless. */
export function isKnownTopic(topic: string): boolean {
  const key = normaliseTopic(topic);
  return key in SYSTEMS_BY_TOPIC || SYSTEMLESS_TOPICS.has(key);
}

/**
 * The organ systems a record belongs to: the union over its topics, in the
 * fixed order of ORGAN_SYSTEMS. A topic that already is a system name maps to
 * itself, so an importer can tag systems directly. Records whose topics map to
 * no specific system get the general system, so every record has at least one.
 */
export function systemsForTopics(topics: readonly string[]): OrganSystem[] {
  const found = new Set<OrganSystem>();
  const byName = new Map(ORGAN_SYSTEMS.map((system) => [system.toLowerCase(), system]));

  for (const topic of topics) {
    const key = normaliseTopic(topic);
    const direct = byName.get(key);

    if (direct) {
      found.add(direct);
      continue;
    }

    for (const system of SYSTEMS_BY_TOPIC[key] ?? []) {
      found.add(system);
    }
  }

  if (found.size === 0) {
    found.add(GENERAL_SYSTEM);
  }

  return ORGAN_SYSTEMS.filter((system) => found.has(system));
}
