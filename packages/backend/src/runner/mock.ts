import type { LlmMessage, LlmOptions } from "../llm/client.js";
import { registerMockHandler } from "../llm/index.js";
import {
  CONCERNS_TASK_MARKER,
  concernPhrase,
  parsePatientContext,
  type PatientContext,
} from "./context.js";
import { TURN_GUIDANCE_MARKER } from "./style.js";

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
  shares: "share",
  plays: "play",
  runs: "run",
  does: "do",
};

/** Record fields sometimes hold placeholder entries such as "None known". */
const EMPTY_VALUES =
  /^(none|none known|no known|no known allergies|no known drug allergies|no relevant family history|no significant family history|no regular medication|nil|n\/a|nothing|no)$/i;

function meaningfulValues(items: string[]): string[] {
  return items.filter((item) => !EMPTY_VALUES.test(item.trim()));
}

const OCCUPATIONS =
  /^(retired\b.*|primary school teacher|secondary school teacher|university student|construction worker|office administrator|office manager|nurse|graphic designer|accountant|marketing assistant|childcare worker|physiotherapist|barista|software developer|warehouse worker|bus mechanic|seamstress|postal worker|coal miner|cleaner|electrician|teacher|student|worker|mechanic)$/i;

/** "a university student" but "an office manager". */
function articleFor(value: string): string {
  const lower = value.toLowerCase();

  if (/^(uni|use|user|eu|one|once|ubiq)/.test(lower)) {
    return "a";
  }

  return /^[aeiou]/.test(lower) ? "an" : "a";
}

/** Swaps third-person possessives in a social-history fragment. */
function myOwn(text: string): string {
  return text.replace(/\b(his|her|their)\b/gi, "my");
}

function firstPersonClause(clause: string): string {
  const trimmed = clause.trim();

  if (!trimmed) {
    return "";
  }

  if (/^(non[- ]smoker|never smoked)$/i.test(trimmed)) {
    return "I do not smoke";
  }

  if (/^binge drinks?\b/i.test(trimmed)) {
    return `I binge drink${trimmed.replace(/^binge drinks?\b/i, "")}`;
  }

  if (/^(irregular|heavy|poor|regular)\s/i.test(trimmed)) {
    return `I have ${trimmed[0]?.toLowerCase()}${trimmed.slice(1)}`;
  }

  if (/^ex[- ]smoker\b/i.test(trimmed)) {
    const rest = trimmed.replace(/^ex[- ]smoker,?\s*/i, "");

    return rest ? `I stopped smoking ${rest}` : "I used to smoke";
  }

  const words = trimmed.split(/\s+/);
  const first = (words[0] ?? "").replace(/,$/, "");
  const mapped = VERB_MAP[first.toLowerCase()];

  if (mapped) {
    const rest = myOwn(words.slice(1).join(" "));

    return `I ${mapped}${rest ? ` ${rest}` : ""}`;
  }

  // "Rarely drinks alcohol" -> "I rarely drink alcohol".
  const adverbVerb = VERB_MAP[(words[1] ?? "").toLowerCase()];

  if (/ly$/i.test(first) && adverbVerb) {
    const rest = myOwn(words.slice(2).join(" "));

    return `I ${first.toLowerCase()} ${adverbVerb}${rest ? ` ${rest}` : ""}`;
  }

  if (/^no\b/i.test(trimmed)) {
    return `I have ${trimmed}`;
  }

  if (OCCUPATIONS.test(trimmed)) {
    return `I am ${articleFor(trimmed)} ${trimmed[0]?.toLowerCase()}${trimmed.slice(1)}`;
  }

  if (/^(widowed|divorced|unemployed|single)$/i.test(trimmed)) {
    return `I am ${trimmed.toLowerCase()}`;
  }

  return `I ${trimmed[0]?.toLowerCase()}${trimmed.slice(1)}`;
}

function firstPerson(item: string): string {
  return item
    .trim()
    .replace(/[.]$/, "")
    .split(/,\s*/)
    .map(firstPersonClause)
    .filter(Boolean)
    .join(" and ");
}

const PRESENT_THIRD_PERSON: Record<string, string> = {
  has: "have",
  is: "am",
  does: "do",
  goes: "go",
  feels: "feel",
  seems: "seem",
  sleeps: "sleep",
  eats: "eat",
  drinks: "drink",
  smokes: "smoke",
  lives: "live",
  works: "work",
  takes: "take",
  suffers: "suffer",
  needs: "need",
  wakes: "wake",
  notices: "notice",
  reports: "report",
  denies: "deny",
  describes: "describe",
  complains: "complain",
  finds: "find",
  gets: "get",
  becomes: "become",
  shows: "show",
  presents: "present",
  uses: "use",
  develops: "develop",
  radiates: "radiate",
  lasts: "last",
  starts: "start",
  stops: "stop",
  comes: "come",
  makes: "make",
  keeps: "keep",
  remains: "remain",
  appears: "appear",
  gains: "gain",
  loses: "lose",
  vomits: "vomit",
  coughs: "cough",
};

const I_VERB_PATTERN = new RegExp(
  `\\bI (${Object.keys(PRESENT_THIRD_PERSON).join("|")})\\b`,
  "gi",
);

/** Rewrites third-person record prose into the patient's own words. */
function firstPersonNarrative(text: string): string {
  return (
    text
      // Object pronouns after a verb ("wakes her twice") become "me".
      .replace(
        /\b(wakes|woke|makes|made|gives|gave|tells|told|takes|took|brings|brought|finds|found|saw|sees|notices|noticed|helps|helped|lets)\s+(her|him|them)\b/gi,
        "$1 me",
      )
      .replace(/\b(he|she|they)\b/gi, "I")
      .replace(/\b(his|her|their)\b/gi, "my")
      .replace(/\b(him|them)\b/gi, "me")
      .replace(/\b(himself|herself|themselves)\b/gi, "myself")
      .replace(/\bthe patient\b/gi, "I")
      // "I has had" -> "I have had"; other subjects keep their agreement.
      .replace(
        I_VERB_PATTERN,
        (_, verb: string) => `I ${PRESENT_THIRD_PERSON[verb.toLowerCase()] ?? verb}`,
      )
      // Conjugated sentences can start with a lowercase "my" after a full stop.
      .replace(/(^|[.!?]\s+)([a-z])/g, (_, boundary: string, letter: string) =>
        `${boundary}${letter.toUpperCase()}`,
      )
  );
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
    .map((item) => sentence(item.finding));
}

function intentFacts(context: PatientContext, intent: Intent): string[] {
  const medication = meaningfulValues(context.medication);
  const allergies = meaningfulValues(context.allergies);
  const familyHistory = meaningfulValues(context.familyHistory);
  const preExisting = meaningfulValues(context.preExistingConditions);

  switch (intent) {
    case "medication": {
      const main =
        medication.length > 0
          ? `I take ${joinList(medication)}.`
          : "I do not take any medication.";
      return [main, ...checklistFindings(context, "medication")];
    }
    case "allergies": {
      const main =
        allergies.length > 0
          ? `I am allergic to ${joinList(allergies)}.`
          : "I have no allergies that I know of.";
      return [main, ...checklistFindings(context, "allergies")];
    }
    case "family": {
      const main =
        familyHistory.length > 0
          ? `In my family, ${joinList(familyHistory)}.`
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
        preExisting.length > 0
          ? `I have ${joinList(preExisting)}.`
          : "I have no other conditions that I know of.";
      return [main, ...checklistFindings(context, "pre-existing conditions")];
    }
    case "gyn": {
      const findings = checklistFindings(context, "gynecological/reproductive");
      return findings.length > 0 ? findings : ["I would rather not talk about that, doctor."];
    }
    case "hpi": {
      const main = context.historyOfPresentIllness
        ? `It is like this: ${firstPersonNarrative(context.historyOfPresentIllness)}`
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
  const unique = segments.filter((segment, index, all) => {
    const normalized = segment.toLowerCase().replace(/[.!?]+$/, "").trim();

    if (!normalized) {
      return false;
    }

    return !all
      .slice(0, index)
      .some((previous) => previous.toLowerCase().includes(normalized));
  });

  return unique
    .slice(0, maxSegments)
    .map((part) => takeSentences(part, sentenceLimit))
    .join(" ")
    .trim();
}

/** The per-turn guidance message the runner adds before the student's message. */
function turnGuidance(messages: LlmMessage[]): string {
  return (
    messages.find((entry) => entry.role === "system" && entry.content.includes(TURN_GUIDANCE_MARKER))
      ?.content ?? ""
  );
}

/**
 * Follows the turn guidance: a worry only shows when the guidance allows it,
 * so the mock is no more repetitive than the real runner should be.
 */
function concernFor(
  context: PatientContext,
  message: string,
  turn: number,
  guidance: string,
): string | undefined {
  const concerns = context.persona.concerns;

  if (concerns.length === 0 || EMPATHY_PATTERN.test(message) || guidance.includes("Do not bring up your worries")) {
    return undefined;
  }

  if (!guidance.includes("A worry may show") && !guidance.includes("asking about your worries")) {
    return undefined;
  }

  const concern = concerns[(hashString(message) + turn) % concerns.length];

  return concern ? concern.trim() : undefined;
}

/** Varied ways to let a worry show, never as the opening words. */
const CONCERN_TEMPLATES: ((concern: string) => string)[] = [
  (concern) => `To be honest, ${concern}.`,
  (concern) => `It's silly, but ${concern}.`,
  (concern) => `Could it be something serious? ${capitalizeFirst(concern)}.`,
  (concern) => `${capitalizeFirst(concern)}, if I'm honest.`,
];

const CONCERN_OPENERS: Array<{ pattern: RegExp; prefix: string }> = [
  { pattern: /^fears?\s+/i, prefix: "I fear " },
  { pattern: /^(is\s+)?(afraid|scared)\s+of\s+/i, prefix: "I am afraid of " },
  { pattern: /^(is\s+)?(worried|concerned)\s+about\s+/i, prefix: "I am worried about " },
  { pattern: /^worries\s+about\s+/i, prefix: "I worry about " },
  { pattern: /^feels\s+/i, prefix: "I feel " },
  { pattern: /^does\s+not\s+want\s+to\s+/i, prefix: "I do not want to " },
  { pattern: /^wants\s+/i, prefix: "I want " },
];

/** Turns a persona concern ("Fears losing independence") into patient speech. */
function firstPersonConcern(concern: string): string {
  const trimmed = concern.trim().replace(/[.!]+$/, "");

  for (const { pattern, prefix } of CONCERN_OPENERS) {
    if (pattern.test(trimmed)) {
      const rest = trimmed.replace(pattern, "");

      return `${prefix}${rest[0]?.toLowerCase()}${rest.slice(1)}`;
    }
  }

  return `I am worried about ${concernPhrase(trimmed)}`;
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

  const guidance = turnGuidance(messages);
  const firstConcern = context.persona.concerns[0];

  // Asked about worries (ideas, concerns, expectations): answer with the concern.
  if (guidance.includes("asking about your worries") && firstConcern) {
    return `Well... ${firstPersonConcern(firstConcern)}.`;
  }

  if (!intent) {
    return "I am not sure, doctor.";
  }

  const segments = intentFacts(context, intent).filter(Boolean);
  let reply = shapeForTalkativeness(context, segments);

  if (!reply) {
    reply = "I am not sure, doctor.";
  }

  const concern = concernFor(context, message, turn, guidance);

  if (concern) {
    const template = CONCERN_TEMPLATES[(hashString(concern) + turn) % CONCERN_TEMPLATES.length];
    reply = `${reply} ${template ? template(firstPersonConcern(concern)) : ""}`.trim();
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
