import type { LlmMessage, LlmOptions } from "../llm/client.js";
import { registerMockHandler } from "../llm/index.js";
import {
  CONCERNS_TASK_MARKER,
  concernPhrase,
  parsePatientContext,
  type PatientContext,
} from "./context.js";

type Intent =
  | "greeting"
  | "medication"
  | "allergies"
  | "family"
  | "social"
  | "gyn"
  | "preExisting"
  | "hpi";

const INTENT_PATTERNS: Array<{ intent: Intent; pattern: RegExp }> = [
  { intent: "gyn", pattern: /\bpregnan|period|menstru|contracept|birth control|\bthe pill\b|\bpill\b/i },
  { intent: "medication", pattern: /\bmedic|medicine|pills?|tablets?|drugs?|prescri|take\b/i },
  {
    intent: "allergies",
    pattern: /\ballerg|reaction|intoleran|anaphyla/i,
  },
  {
    intent: "family",
    pattern: /\bfamily|mother|father|parent|sibling|brother|sister|hereditary|runs in/i,
  },
  {
    intent: "social",
    pattern:
      /\bsmok|cigarette|tobacco|alcohol|drink|work|job|live|hous|home|partner|marri|exercise|diet|sleep/i,
  },
  {
    intent: "preExisting",
    pattern:
      /\bcondition|chronic|illness|diagnos|suffer|problems? before|history of|medical history|health before|disease/i,
  },
  {
    intent: "hpi",
    pattern:
      /\bpain|where|when|start|begin|onset|how long|feel|symptom|worse|better|radiat|spread|fever|nausea|dizz|short of breath|cough|hurt/i,
  },
];

const GREETING_PATTERN = /^(hello|hi|hey|good (morning|afternoon|evening))\b/i;

const EMPATHY_PATTERN =
  /\b(i understand|that sounds|sounds (hard|difficult|tough)|i am sorry|i'm sorry|sorry to hear|must be (hard|difficult|tough|worried|scary|awful)|i can (imagine|see)|how (are you|do you) feel|you (must|seem) (worried|upset|scared|anxious)|it makes sense|thank you for sharing|take your time)\b/i;

const JARGON_TERMS = [
  "dyspnea",
  "dyspnoea",
  "myocardial",
  "hypertension",
  "anamnesis",
  "etiology",
  "aetiology",
  "edema",
  "oedema",
  "syncope",
  "palpitations",
  "angina",
  "infarction",
  "neoplasm",
  "analgesic",
  "pyrexia",
  "malaise",
  "dysphagia",
  "hemoptysis",
];

const CATEGORY_BY_INTENT: Partial<Record<Intent, string>> = {
  medication: "medication",
  allergies: "allergies",
  family: "family history",
  social: "social history",
  gyn: "gynecological/reproductive",
  preExisting: "pre-existing conditions",
  hpi: "current complaint",
};

function hashString(value: string): number {
  let hash = 0x811c9dc5;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}

function lastUserMessage(messages: LlmMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === "user") {
      return message.content;
    }
  }

  return "";
}

function systemText(messages: LlmMessage[]): string {
  return messages.find((message) => message.role === "system")?.content ?? "";
}

function joinList(items: string[]): string {
  if (items.length === 0) {
    return "";
  }

  if (items.length === 1) {
    return items[0] ?? "";
  }

  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function capitalizeFirst(value: string): string {
  const trimmed = value.trim();

  if (!trimmed) {
    return trimmed;
  }

  return trimmed[0]?.toUpperCase() + trimmed.slice(1);
}

function sentence(value: string): string {
  const trimmed = value.trim();

  if (!trimmed) {
    return trimmed;
  }

  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function takeSentences(value: string, limit: number): string {
  const parts = value.match(/[^.!?]+[.!?]?/g)?.map((part) => part.trim()).filter(Boolean) ?? [];

  if (parts.length === 0) {
    return value.trim();
  }

  return parts.slice(0, limit).join(" ");
}

const VERB_MAP: Record<string, string> = {
  smokes: "smoke",
  drinks: "drink",
  works: "work",
  lives: "live",
  has: "have",
  is: "am",
  takes: "take",
  suffers: "suffer",
  denies: "do not have",
  exercises: "exercise",
  walks: "walk",
  eats: "eat",
  sleeps: "sleep",
  smoker: "smoke",
};

function firstPerson(item: string): string {
  const trimmed = item.trim().replace(/[.]$/, "");

  if (!trimmed) {
    return "";
  }

  if (/^non[- ]smoker$/i.test(trimmed)) {
    return "I do not smoke";
  }

  const words = trimmed.split(/\s+/);
  const first = words[0] ?? "";
  const mapped = VERB_MAP[first.toLowerCase()];

  if (mapped) {
    return `I ${mapped}${words.length > 1 ? ` ${words.slice(1).join(" ")}` : ""}`;
  }

  if (/^no\b/i.test(trimmed)) {
    return `I have ${trimmed}`;
  }

  return `I ${trimmed[0]?.toLowerCase()}${trimmed.slice(1)}`;
}

function detectIntent(message: string): Intent | undefined {
  const trimmed = message.trim();

  if (trimmed.length <= 40 && GREETING_PATTERN.test(trimmed)) {
    return "greeting";
  }

  for (const { intent, pattern } of INTENT_PATTERNS) {
    if (pattern.test(trimmed)) {
      return intent;
    }
  }

  return undefined;
}

function findJargon(message: string): string | undefined {
  const lower = message.toLowerCase();

  return JARGON_TERMS.find((term) => lower.includes(term));
}

function checklistFindings(context: PatientContext, category: string): string[] {
  return context.checklist
    .filter((item) => item.category === category)
    .map((item) => item.finding);
}

function intentFacts(context: PatientContext, intent: Intent): string[] {
  switch (intent) {
    case "medication": {
      const main =
        context.medication.length > 0
          ? `I take ${joinList(context.medication)}.`
          : "I do not take any medication.";
      return [main, ...checklistFindings(context, "medication")];
    }
    case "allergies": {
      const main =
        context.allergies.length > 0
          ? `I am allergic to ${joinList(context.allergies)}.`
          : "I have no allergies that I know of.";
      return [main, ...checklistFindings(context, "allergies")];
    }
    case "family": {
      const main =
        context.familyHistory.length > 0
          ? `In my family, ${joinList(context.familyHistory)}.`
          : "I do not know of anything that runs in my family.";
      return [main, ...checklistFindings(context, "family history")];
    }
    case "social": {
      const main =
        context.socialHistory.length > 0
          ? context.socialHistory.map(firstPerson).join(". ")
          : "There is not much to tell about my daily life.";
      return [sentence(main), ...checklistFindings(context, "social history")];
    }
    case "preExisting": {
      const main =
        context.preExistingConditions.length > 0
          ? `I have ${joinList(context.preExistingConditions)}.`
          : "I have no other conditions that I know of.";
      return [main, ...checklistFindings(context, "pre-existing conditions")];
    }
    case "gyn": {
      const findings = checklistFindings(context, "gynecological/reproductive");
      return findings.length > 0 ? findings : ["I would rather not talk about that, doctor."];
    }
    case "hpi": {
      const main = context.historyOfPresentIllness
        ? `It is like this: ${context.historyOfPresentIllness}`
        : "";
      return [main, ...checklistFindings(context, "current complaint")].filter(Boolean);
    }
    case "greeting": {
      return [sentence(capitalizeFirst(context.chiefComplaint))];
    }
  }
}

function shapeForTalkativeness(
  context: PatientContext,
  segments: string[],
): string {
  const talkativeness = context.persona.talkativeness;
  const maxSegments = talkativeness === "low" ? 1 : talkativeness === "medium" ? 2 : 3;
  const sentenceLimit = talkativeness === "low" ? 1 : talkativeness === "medium" ? 2 : 4;

  return segments
    .slice(0, maxSegments)
    .map((part) => takeSentences(part, sentenceLimit))
    .join(" ")
    .trim();
}

function concernFor(context: PatientContext, message: string, turn: number): string | undefined {
  const concerns = context.persona.concerns;

  if (concerns.length === 0 || EMPATHY_PATTERN.test(message)) {
    return undefined;
  }

  const seed = hashString(message) + turn;

  if (seed % 3 !== 0) {
    return undefined;
  }

  const concern = concerns[seed % concerns.length];

  return concern ? concernPhrase(concern) : undefined;
}

/** Builds the deterministic patient reply for the mock runner. */
export function mockPatientReply(messages: LlmMessage[]): string {
  const context = parsePatientContext(systemText(messages));

  if (!context) {
    return "I am not sure, doctor.";
  }

  const message = lastUserMessage(messages);
  const turn = messages.filter((entry) => entry.role === "assistant").length;
  const intent = detectIntent(message);

  if (intent === "greeting") {
    return shapeForTalkativeness(context, intentFacts(context, intent));
  }

  const jargon = findJargon(message);

  if (jargon && context.persona.healthLiteracy !== "high") {
    return `I am sorry, I do not understand "${jargon}". What does that mean?`;
  }

  if (!intent) {
    return "I am not sure, doctor.";
  }

  const segments = intentFacts(context, intent).filter(Boolean);
  let reply = shapeForTalkativeness(context, segments);

  if (!reply) {
    reply = "I am not sure, doctor.";
  }

  const concern = concernFor(context, message, turn);

  if (concern) {
    reply = `${reply} To be honest, I am worried that it could be ${concern}.`;
  }

  return reply;
}

function concernsReply(messages: LlmMessage[]): string {
  const text = systemText(messages);
  const marker = text.indexOf(CONCERNS_TASK_MARKER);
  const raw = marker === -1 ? "" : text.slice(marker + CONCERNS_TASK_MARKER.length).trim();

  let chiefComplaint = "their complaint";
  let concerns: string[] = [];

  try {
    const payload = JSON.parse(raw) as { chiefComplaint?: unknown; concerns?: unknown };

    if (typeof payload.chiefComplaint === "string" && payload.chiefComplaint.trim()) {
      chiefComplaint = payload.chiefComplaint.trim();
    }

    if (Array.isArray(payload.concerns)) {
      concerns = payload.concerns.filter((value): value is string => typeof value === "string");
    }
  } catch {
    // Fall back to the generic sentence below.
  }

  const concern = concerns[0];

  if (!concern) {
    return `The patient has no particular worry beyond getting help for the ${chiefComplaint}.`;
  }

  return `The patient fears that the ${chiefComplaint} could mean ${concernPhrase(concern)}, so this topic makes them visibly worried.`;
}

/**
 * Registers the deterministic runner mock. Imported for its side effect by the
 * runner module, so the full app works without GROQ_API_KEY.
 */
export function registerRunnerMock(): void {
  registerMockHandler("runner", (messages, _opts: LlmOptions) => {
    if (systemText(messages).includes(CONCERNS_TASK_MARKER)) {
      return concernsReply(messages);
    }

    return mockPatientReply(messages);
  });
}

if (process.env.LLM_MOCK === "1" || !process.env.GROQ_API_KEY) {
  registerRunnerMock();
}
