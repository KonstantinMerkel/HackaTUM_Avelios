import type { LlmMessage } from "../llm/index.js";
import { registerMockHandler } from "../llm/index.js";

/**
 * Deterministic evaluator used when the mock LLM is active. Every evaluator
 * prompt carries a fenced JSON payload; this handler reads it and answers with
 * keyword matching so the whole app works without a provider key.
 */

type JsonObject = Record<string, unknown>;

interface MockUtterance {
  id: string;
  speaker: string;
  text: string;
}

interface MockItem {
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

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Reads the last fenced JSON payload from the prompt messages. */
function extractPayload(messages: LlmMessage[]): JsonObject | undefined {
  const text = messages.map((message) => message.content).join("\n");
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  const block = blocks.at(-1)?.[1];

  if (!block) {
    return undefined;
  }

  try {
    return asObject(JSON.parse(block));
  } catch {
    return undefined;
  }
}

function readItems(payload: JsonObject): MockItem[] {
  const items = payload.items;

  if (!Array.isArray(items)) {
    return [];
  }

  return items.flatMap((value) => {
    const item = asObject(value);
    const itemId = item ? asString(item.itemId) : undefined;

    if (!item || !itemId) {
      return [];
    }

    return [
      {
        itemId,
        source: asString(item.source) ?? "case",
        category: asString(item.category) ?? "",
        finding: asString(item.finding) ?? "",
      },
    ];
  });
}

function readUtterances(payload: JsonObject): MockUtterance[] {
  const utterances = payload.utterances;

  if (!Array.isArray(utterances)) {
    return [];
  }

  return utterances.flatMap((value) => {
    const utterance = asObject(value);
    const id = utterance ? asString(utterance.id) : undefined;
    const text = utterance ? asString(utterance.text) : undefined;

    if (!utterance || !id || text === undefined) {
      return [];
    }

    return [{ id, speaker: asString(utterance.speaker) ?? "", text }];
  });
}

function stem(word: string): string {
  for (const suffix of ["ations", "ation", "ings", "ing", "ies", "ied", "ed", "es", "s"]) {
    if (word.length - suffix.length >= 3 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length);
    }
  }

  return word;
}

function tokenise(text: string): string[] {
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

function textMatches(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  const tokens = tokenise(text);

  return keywords.some((keyword) => {
    if (keyword.includes(" ")) {
      return lower.includes(keyword);
    }

    return tokens.some((token) => tokenMatches(token, keyword));
  });
}

function itemKeywords(item: MockItem): { keywords: string[]; required: number } {
  const findingTokens = tokenise(item.finding).filter(
    (token) => token.length >= 4 && !STOP_WORDS.has(token),
  );

  if (item.source === "standard") {
    const categoryWords = CATEGORY_SYNONYMS[item.category] ?? [];
    const keywords = [...categoryWords, ...findingTokens];
    return { keywords, required: 1 };
  }

  return { keywords: findingTokens, required: Math.min(2, findingTokens.length) };
}

function countMatches(text: string, keywords: string[]): number {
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

function looksLikeQuestion(text: string): boolean {
  const trimmed = text.trim();

  return (
    trimmed.endsWith("?") ||
    /^(who|what|when|where|why|how|do|does|did|are|is|was|were|can|could|have|has|had|would|will|any|tell me|describe|walk me)\b/i.test(
      trimmed,
    )
  );
}

function coverChecklist(payload: JsonObject): unknown {
  const items = readItems(payload);
  const utterances = readUtterances(payload);

  const coveredAt = new Map<string, string | null>();

  for (const item of items) {
    const { keywords, required } = itemKeywords(item);
    let found: string | null = null;

    if (required > 0) {
      for (let index = 0; index < utterances.length; index += 1) {
        const utterance = utterances[index];

        if (!utterance) {
          continue;
        }

        if (utterance.speaker === "student") {
          if (countMatches(utterance.text, keywords) >= required) {
            found = utterance.id;
            break;
          }

          continue;
        }

        // A patient can reveal a finding in their own words without echoing
        // every keyword of the checklist label, for example "combined oral
        // contraceptive" for "contraceptive pill". One clear match in a
        // patient answer is enough.
        const patientRequired = required <= 1 ? required : required - 1;

        if (countMatches(utterance.text, keywords) < patientRequired) {
          continue;
        }

        const question = index > 0 ? utterances[index - 1] : undefined;

        if (question?.speaker === "student" && looksLikeQuestion(question.text)) {
          found = question.id;
          break;
        }
      }
    }

    coveredAt.set(item.itemId, found);
  }

  return {
    items: items.map((item) => ({
      itemId: item.itemId,
      coveredAtUtteranceId: coveredAt.get(item.itemId) ?? null,
    })),
  };
}

const EMOTION_PATTERN =
  /\b(worr\w*|scared|afraid|fear\w*|anxi\w*|nervous|upset|cry\w*|stress\w*|pain\w*|hurt\w*|terrible|awful|frighten\w*|panic\w*|concern\w*|depress\w*|sad\w*|hopeless|helpless|empty|miserable|overwhelm\w*|lonely|alone|guilt\w*|ashamed|embarrass\w*|frustrat\w*|angry|irritab\w*|exhaust\w*|tired|dying|suicid\w*)\b/;

const EMPATHY_PATTERN =
  /\b(i understand|understand that|understand|that sounds|must be|i'?m sorry|sorry|worried|let'?s|how do you feel|how are you feeling|tell me more|i can see|i hear you|take your time|you'?re safe|that'?s (hard|tough|difficult)|i appreciate)\b/;

function concernTokens(payload: JsonObject): string[] {
  const concerns = payload.concerns;

  if (!Array.isArray(concerns)) {
    return [];
  }

  return concerns
    .flatMap((value) => (typeof value === "string" ? tokenise(value) : []))
    .filter((token) => token.length >= 4 && !STOP_WORDS.has(token));
}

function isEmotional(text: string, concernWords: string[]): boolean {
  if (EMOTION_PATTERN.test(text)) {
    return true;
  }

  const tokens = tokenise(text);
  return concernWords.some((word) => tokens.some((token) => tokenMatches(token, word)));
}

function analyseEmpathyMock(payload: JsonObject): unknown {
  const utterances = readUtterances(payload);
  const concerns = concernTokens(payload);
  const opportunities: unknown[] = [];

  for (let index = 0; index < utterances.length; index += 1) {
    const patient = utterances[index];

    if (!patient || patient.speaker !== "patient" || !isEmotional(patient.text, concerns)) {
      continue;
    }

    const reply = utterances.slice(index + 1).find((line) => line.speaker === "student");
    const addressed = reply ? EMPATHY_PATTERN.test(reply.text) : false;

    opportunities.push({
      patientUtteranceId: patient.id,
      studentUtteranceId: reply?.id ?? null,
      addressed,
      rationale: addressed
        ? "The student named or explored the patient's emotion."
        : "The patient showed emotion and the student did not respond to it.",
    });
  }

  return { opportunities };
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

function compareDiagnosisMock(payload: JsonObject): unknown {
  const suspected = asString(payload.suspected) ?? "";
  const actual = asString(payload.actual) ?? "";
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

function evaluatorMock(messages: LlmMessage[]): unknown {
  const payload = extractPayload(messages);

  if (!payload) {
    return {};
  }

  switch (payload.task) {
    case "checklist-coverage":
      return coverChecklist(payload);
    case "empathy":
      return analyseEmpathyMock(payload);
    case "diagnosis":
      return compareDiagnosisMock(payload);
    default:
      return {};
  }
}

if (process.env.LLM_MOCK === "1" || !process.env.GROQ_API_KEY) {
  registerMockHandler("evaluator", evaluatorMock);
}
