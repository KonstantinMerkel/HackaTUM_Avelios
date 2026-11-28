/**
 * Deterministic text heuristics shared by the evaluator mock and the decision
 * mock. They approximate what a model would answer so the app works without a
 * provider key and so gated signals have a cheap local fallback.
 */

export interface ChecklistHint {
  itemId: string;
  source: string;
  category: string;
  finding: string;
}

const STOP_WORDS = new Set([
  "a",
  "about",
  "all",
  "an",
  "and",
  "any",
  "are",
  "ask",
  "asked",
  "asking",
  "at",
  "be",
  "been",
  "before",
  "by",
  "current",
  "did",
  "do",
  "does",
  "for",
  "from",
  "had",
  "has",
  "have",
  "history",
  "how",
  "in",
  "is",
  "it",
  "last",
  "of",
  "on",
  "or",
  "patient",
  "possible",
  "since",
  "that",
  "the",
  "their",
  "this",
  "to",
  "was",
  "were",
  "what",
  "when",
  "where",
  "whether",
  "which",
  "why",
  "with",
]);

/**
 * Topic words for standard categories. Item findings contribute the specific
 * words on top of these, so both "any allergies" and "penicillin reaction"
 * count.
 */
const CATEGORY_SYNONYMS: Record<string, string[]> = {
  allergies: ["allerg", "react", "intoleran"],
  medication: ["medic", "drug", "prescri", "tablet", "pill", "dose", "treatment"],
  "pre-existing conditions": [
    "condition",
    "disease",
    "illness",
    "diagnos",
    "chronic",
    "problem",
  ],
  "family history": [
    "family",
    "relative",
    "parent",
    "mother",
    "father",
    "sibling",
    "brother",
    "sister",
    "hereditar",
  ],
  "social history": ["social", "job", "work", "live", "occupation", "home"],
  "gynecological/reproductive": ["gynecolog", "reproductive"],
  "review of systems": [
    "fever",
    "weight",
    "appetite",
    "sleep",
    "bowel",
    "urine",
    "rash",
    "vision",
    "fatigue",
  ],
  "current complaint": ["complaint", "symptom"],
};

function stem(word: string): string {
  for (const suffix of ["ations", "ation", "ings", "ing", "ies", "ied", "ed", "es", "s"]) {
    if (word.length - suffix.length >= 3 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length);
    }
  }

  return word;
}

export function tokenise(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0)
    .map(stem);
}

function tokenMatches(token: string, keyword: string): boolean {
  const key = stem(keyword.toLowerCase());

  if (token === key) {
    return true;
  }

  return token.length >= 4 && key.length >= 4 && token.startsWith(key);
}

function countKeywordMatches(text: string, keywords: string[]): number {
  const lower = text.toLowerCase();
  const tokens = tokenise(text);
  let count = 0;

  for (const keyword of keywords) {
    const matched = keyword.includes(" ")
      ? lower.includes(keyword)
      : tokens.some((token) => tokenMatches(token, keyword));

    if (matched) {
      count += 1;
    }
  }

  return count;
}

export function itemKeywords(item: ChecklistHint): { keywords: string[]; required: number } {
  const findingTokens = tokenise(item.finding).filter(
    (token) => token.length >= 4 && !STOP_WORDS.has(token),
  );

  if (item.source === "standard") {
    const categoryWords = CATEGORY_SYNONYMS[item.category] ?? [];
    return { keywords: [...categoryWords, ...findingTokens], required: 1 };
  }

  return { keywords: findingTokens, required: Math.min(2, findingTokens.length) };
}

export function countItemMatches(text: string, item: ChecklistHint): number {
  return countKeywordMatches(text, itemKeywords(item).keywords);
}

/** How many matches a patient answer needs to reveal a finding. */
export function patientMatchesRequired(item: ChecklistHint): number {
  const { required } = itemKeywords(item);
  return required <= 1 ? required : required - 1;
}

export function looksLikeQuestion(text: string): boolean {
  const trimmed = text.trim();

  return (
    trimmed.endsWith("?") ||
    /^(who|what|when|where|why|how|do|does|did|are|is|was|were|can|could|have|has|had|would|will|any|tell me|describe|walk me)\b/i.test(
      trimmed,
    )
  );
}

export const EMOTION_PATTERN =
  /\b(worr\w*|scared|afraid|fear\w*|anxi\w*|nervous|upset|cry\w*|stress\w*|terrified|frighten\w*|panic\w*|concern\w*|depress\w*|sad\w*|hopeless|helpless|miserable|overwhelm\w*|lonely|guilt\w*|ashamed|embarrass\w*|frustrat\w*|angry|irritab\w*|exhaust\w*|dying|suicid\w*|burden\w*)\b/;

/** Emotion language, not a plain symptom description. */
export function isEmotionalText(text: string): boolean {
  return EMOTION_PATTERN.test(text);
}

/** True when a turn names a persona concern without expressing a feeling. */
export function mentionsConcern(text: string, concerns: string[]): boolean {
  const tokens = new Set(tokenise(text));

  return concerns.some((concern) =>
    tokenise(concern).some(
      (token) => token.length >= 4 && !STOP_WORDS.has(token) && tokens.has(token),
    ),
  );
}

const DIAGNOSIS_SYNONYMS: Record<string, string[]> = {
  "myocardial infarction": [
    "myocardial infarction",
    "heart attack",
    "stemi",
    "nstemi",
    "coronary thrombosis",
  ],
  hypertension: ["hypertension", "high blood pressure", "htn"],
  "diabetes mellitus": ["diabetes mellitus", "diabetes", "high blood sugar", "hyperglycemia"],
  stroke: ["stroke", "cerebrovascular accident", "cva"],
  pneumonia: ["pneumonia", "lung infection"],
  asthma: ["asthma", "reactive airway disease"],
  copd: ["copd", "chronic obstructive pulmonary disease", "emphysema"],
  "gastroesophageal reflux disease": [
    "gastroesophageal reflux disease",
    "gastroesophageal reflux",
    "acid reflux",
    "reflux",
    "gerd",
  ],
  "urinary tract infection": ["urinary tract infection", "bladder infection", "uti"],
  migraine: ["migraine", "migraine headache"],
  appendicitis: ["appendicitis"],
  "pulmonary embolism": ["pulmonary embolism", "lung clot"],
  "deep vein thrombosis": ["deep vein thrombosis", "dvt", "blood clot in the leg"],
  angina: ["angina", "stable angina", "unstable angina"],
  "heart failure": ["heart failure", "congestive heart failure", "chf"],
  "atrial fibrillation": ["atrial fibrillation", "afib"],
  gastroenteritis: ["gastroenteritis", "stomach flu", "stomach bug"],
  anxiety: ["anxiety", "anxiety disorder", "panic attack"],
  depression: ["depression", "depressive episode"],
  hypothyroidism: ["hypothyroidism", "underactive thyroid"],
  hyperthyroidism: ["hyperthyroidism", "overactive thyroid"],
  anemia: ["anemia", "anaemia", "iron deficiency"],
  tonsillitis: ["tonsillitis", "strep throat"],
  sinusitis: ["sinusitis", "sinus infection"],
  "otitis media": ["otitis media", "ear infection"],
  "kidney stones": ["kidney stones", "renal colic", "nephrolithiasis"],
  bronchitis: ["bronchitis", "chest cold"],
};

const DIAGNOSIS_STOP_WORDS = new Set(["a", "an", "the", "of", "in", "on", "with", "and"]);

function canonicalDiagnosis(text: string): { label: string; tokens: Set<string> } {
  const lower = text.toLowerCase();

  for (const [label, variants] of Object.entries(DIAGNOSIS_SYNONYMS)) {
    if (variants.some((variant) => lower.includes(variant))) {
      return {
        label,
        tokens: new Set(tokenise(label).filter((token) => !DIAGNOSIS_STOP_WORDS.has(token))),
      };
    }
  }

  const tokens = new Set(
    tokenise(lower).filter((token) => !DIAGNOSIS_STOP_WORDS.has(token)),
  );

  return { label: [...tokens].sort().join(" "), tokens };
}

export interface DiagnosisHint {
  match: "correct" | "partial" | "incorrect";
  explanation: string;
}

/** Compares two diagnosis labels with synonyms and token overlap. */
export function compareDiagnosisText(suspected: string, actual: string): DiagnosisHint {
  const suspectedCanonical = canonicalDiagnosis(suspected);
  const actualCanonical = canonicalDiagnosis(actual);

  if (
    suspectedCanonical.label.length > 0 &&
    suspectedCanonical.label === actualCanonical.label
  ) {
    return {
      match: "correct",
      explanation: `"${suspected}" names the same condition as "${actual}".`,
    };
  }

  const overlap = [...suspectedCanonical.tokens].filter((token) =>
    actualCanonical.tokens.has(token),
  );

  if (overlap.length > 0 && overlap.length === suspectedCanonical.tokens.size) {
    return {
      match: "correct",
      explanation: `"${suspected}" covers the key terms of "${actual}".`,
    };
  }

  const score = overlap.length / Math.max(1, actualCanonical.tokens.size);

  if (score >= 0.6) {
    return {
      match: "correct",
      explanation: `"${suspected}" is a close match for "${actual}".`,
    };
  }

  if (score >= 0.34) {
    return {
      match: "partial",
      explanation: `"${suspected}" points in the right direction but is not the exact diagnosis "${actual}".`,
    };
  }

  return {
    match: "incorrect",
    explanation: `"${suspected}" does not match the case diagnosis "${actual}".`,
  };
}

export interface NextStepsHint {
  correctness: "correct" | "partial" | "incorrect";
  completeness: "complete" | "partial" | "incomplete";
  explanation: string;
}

/** Splits a free-text list of next steps into items ("X-ray, ECG and troponin"). */
export function splitNextSteps(text: string): string[] {
  return text
    .split(/[,;\n]|\band\b|\bthen\b|\+/i)
    .map((item) => item.trim())
    .filter((item) => item.length > 1);
}

/**
 * Deterministic stand-in for the next-steps judgement in mocks: a few targeted
 * steps are correct and complete, one step is incomplete, and a long shotgun
 * list is complete but not correct.
 */
export function assessNextStepsText(text: string): NextStepsHint {
  const count = splitNextSteps(text).length;
  const correctness = count <= 4 ? "correct" : count <= 6 ? "partial" : "incorrect";
  const completeness = count >= 3 ? "complete" : count >= 1 ? "partial" : "incomplete";
  return {
    correctness,
    completeness,
    explanation: `${count} step(s) named; ${correctness === "correct" ? "all targeted" : "includes unneeded steps"}, ${completeness === "complete" ? "key steps covered" : "key steps missing"}.`,
  };
}

export type IndicationHint = "indicated" | "defensible" | "unnecessary";

/**
 * Deterministic indication guess for the mocks: a test counts as indicated
 * when its name or search words appear in the case or the conversation before
 * it was ordered, defensible when only a broad word overlaps, and unnecessary
 * otherwise.
 */
export function investigationIndicationText(
  test: { name: string; keywords: string[] },
  context: string,
): IndicationHint {
  const haystack = context.toLowerCase();

  if (test.keywords.some((keyword) => keyword.length > 2 && haystack.includes(keyword.toLowerCase()))) {
    return "indicated";
  }

  const words = test.name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 4);

  return words.some((word) => haystack.includes(word)) ? "defensible" : "unnecessary";
}
