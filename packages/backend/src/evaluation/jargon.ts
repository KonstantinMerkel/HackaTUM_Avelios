import type { TranscriptLine } from "./analysis.js";

export interface JargonEntry {
  term: string;
  plainAlternative: string;
}

export interface JargonFlag {
  utteranceId: string;
  term: string;
  plainAlternative: string;
}

/**
 * Built-in dictionary of medical terms that a lay patient is unlikely to
 * understand, with a plain-language alternative.
 */
export const JARGON_DICTIONARY: JargonEntry[] = [
  { term: "hypertension", plainAlternative: "high blood pressure" },
  { term: "hypotension", plainAlternative: "low blood pressure" },
  { term: "myocardial infarction", plainAlternative: "heart attack" },
  { term: "angina", plainAlternative: "chest pain from the heart" },
  { term: "arrhythmia", plainAlternative: "irregular heartbeat" },
  { term: "tachycardia", plainAlternative: "fast heartbeat" },
  { term: "bradycardia", plainAlternative: "slow heartbeat" },
  { term: "palpitations", plainAlternative: "heart racing" },
  { term: "syncope", plainAlternative: "fainting" },
  { term: "presyncope", plainAlternative: "feeling faint" },
  { term: "oedema", plainAlternative: "swelling" },
  { term: "edema", plainAlternative: "swelling" },
  { term: "dyspnoea", plainAlternative: "shortness of breath" },
  { term: "dyspnea", plainAlternative: "shortness of breath" },
  { term: "orthopnoea", plainAlternative: "breathlessness lying flat" },
  { term: "apnea", plainAlternative: "stopped breathing" },
  { term: "apnoea", plainAlternative: "stopped breathing" },
  { term: "haemoptysis", plainAlternative: "coughing up blood" },
  { term: "hemoptysis", plainAlternative: "coughing up blood" },
  { term: "cyanosis", plainAlternative: "blue lips or skin" },
  { term: "hypoxia", plainAlternative: "low oxygen" },
  { term: "ischaemia", plainAlternative: "reduced blood flow" },
  { term: "ischemia", plainAlternative: "reduced blood flow" },
  { term: "thrombosis", plainAlternative: "blood clot" },
  { term: "embolism", plainAlternative: "blood clot" },
  { term: "atherosclerosis", plainAlternative: "hardened arteries" },
  { term: "aneurysm", plainAlternative: "bulging blood vessel" },
  { term: "claudication", plainAlternative: "leg pain when walking" },
  { term: "haemorrhage", plainAlternative: "heavy bleeding" },
  { term: "hemorrhage", plainAlternative: "heavy bleeding" },
  { term: "haematemesis", plainAlternative: "vomiting blood" },
  { term: "hematemesis", plainAlternative: "vomiting blood" },
  { term: "melaena", plainAlternative: "black stools" },
  { term: "melena", plainAlternative: "black stools" },
  { term: "haematochezia", plainAlternative: "blood in stools" },
  { term: "dysphagia", plainAlternative: "trouble swallowing" },
  { term: "odynophagia", plainAlternative: "painful swallowing" },
  { term: "nausea", plainAlternative: "feeling sick" },
  { term: "emesis", plainAlternative: "vomiting" },
  { term: "diarrhoea", plainAlternative: "loose stools" },
  { term: "diarrhea", plainAlternative: "loose stools" },
  { term: "constipation", plainAlternative: "hard stools" },
  { term: "dysuria", plainAlternative: "pain when peeing" },
  { term: "haematuria", plainAlternative: "blood in urine" },
  { term: "hematuria", plainAlternative: "blood in urine" },
  { term: "nocturia", plainAlternative: "waking up to pee" },
  { term: "polyuria", plainAlternative: "peeing a lot" },
  { term: "polydipsia", plainAlternative: "drinking a lot" },
  { term: "oliguria", plainAlternative: "little urine" },
  { term: "incontinence", plainAlternative: "leaking urine" },
  { term: "pruritus", plainAlternative: "itching" },
  { term: "erythema", plainAlternative: "redness" },
  { term: "urticaria", plainAlternative: "hives" },
  { term: "alopecia", plainAlternative: "hair loss" },
  { term: "neoplasm", plainAlternative: "growth" },
  { term: "carcinoma", plainAlternative: "cancer" },
  { term: "malignant", plainAlternative: "cancer" },
  { term: "benign", plainAlternative: "harmless" },
  { term: "metastasis", plainAlternative: "cancer spread" },
  { term: "biopsy", plainAlternative: "tissue sample" },
  { term: "endoscopy", plainAlternative: "camera test" },
  { term: "colonoscopy", plainAlternative: "bowel camera test" },
  { term: "laparoscopy", plainAlternative: "keyhole surgery" },
  { term: "intubation", plainAlternative: "breathing tube" },
  { term: "analgesic", plainAlternative: "painkiller" },
  { term: "antipyretic", plainAlternative: "fever medicine" },
  { term: "antiemetic", plainAlternative: "sickness medicine" },
  { term: "anticoagulant", plainAlternative: "blood thinner" },
  { term: "diuretic", plainAlternative: "water tablet" },
  { term: "corticosteroid", plainAlternative: "steroid medicine" },
  { term: "antihypertensive", plainAlternative: "blood pressure medicine" },
  { term: "bronchodilator", plainAlternative: "inhaler medicine" },
  { term: "nsaid", plainAlternative: "anti-inflammatory painkiller" },
  { term: "prophylaxis", plainAlternative: "prevention" },
  { term: "idiopathic", plainAlternative: "unknown cause" },
  { term: "iatrogenic", plainAlternative: "caused by treatment" },
  { term: "chronic", plainAlternative: "long lasting" },
  { term: "acute", plainAlternative: "sudden" },
  { term: "febrile", plainAlternative: "feverish" },
  { term: "afebrile", plainAlternative: "no fever" },
  { term: "malaise", plainAlternative: "feeling unwell" },
  { term: "lethargy", plainAlternative: "tiredness" },
  { term: "cachexia", plainAlternative: "severe weight loss" },
  { term: "ascites", plainAlternative: "belly fluid" },
  { term: "jaundice", plainAlternative: "yellow skin" },
  { term: "hepatomegaly", plainAlternative: "enlarged liver" },
  { term: "splenomegaly", plainAlternative: "enlarged spleen" },
  { term: "lymphadenopathy", plainAlternative: "swollen glands" },
  { term: "neuropathy", plainAlternative: "nerve damage" },
  { term: "paraesthesia", plainAlternative: "tingling" },
  { term: "paresis", plainAlternative: "weakness" },
  { term: "hemiplegia", plainAlternative: "one-sided paralysis" },
  { term: "ataxia", plainAlternative: "unsteady walking" },
  { term: "vertigo", plainAlternative: "spinning dizziness" },
  { term: "tinnitus", plainAlternative: "ringing in ears" },
  { term: "photophobia", plainAlternative: "light hurting eyes" },
  { term: "diplopia", plainAlternative: "double vision" },
  { term: "seizure", plainAlternative: "fit" },
  { term: "convulsion", plainAlternative: "fit" },
  { term: "dementia", plainAlternative: "memory loss" },
  { term: "delirium", plainAlternative: "confusion" },
  { term: "psychosis", plainAlternative: "losing touch with reality" },
  { term: "insomnia", plainAlternative: "trouble sleeping" },
  { term: "somnolence", plainAlternative: "sleepiness" },
];

const EXPLANATION_CUES = [
  "means",
  "also called",
  "in other words",
  "which is",
  "that is",
  "so to speak",
  "in plain words",
];

const PLAIN_STOP_WORDS = new Set(["a", "an", "the", "of", "or", "to", "your", "when", "in"]);

const TERM_PATTERNS = JARGON_DICTIONARY.map((entry) => ({
  ...entry,
  pattern: new RegExp(`\\b${entry.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
}));

function isExplained(text: string, plainAlternative: string): boolean {
  const lower = text.toLowerCase();

  if (lower.includes(plainAlternative.toLowerCase())) {
    return true;
  }

  if (EXPLANATION_CUES.some((cue) => lower.includes(cue))) {
    return true;
  }

  const plainWords = plainAlternative
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1 && !PLAIN_STOP_WORDS.has(word));

  if (plainWords.length === 0) {
    return false;
  }

  const present = plainWords.filter((word) => lower.includes(word)).length;
  return present / plainWords.length >= 0.6;
}

/**
 * Finds jargon in the student's utterances unless the same utterance explains
 * the term in plain words.
 */
export function detectJargon(transcript: TranscriptLine[]): JargonFlag[] {
  const flags: JargonFlag[] = [];

  for (const line of transcript) {
    if (line.speaker !== "student") {
      continue;
    }

    for (const entry of TERM_PATTERNS) {
      if (!entry.pattern.test(line.text) || isExplained(line.text, entry.plainAlternative)) {
        continue;
      }

      flags.push({
        utteranceId: line.id,
        term: entry.term,
        plainAlternative: entry.plainAlternative,
      });
    }
  }

  return flags;
}
