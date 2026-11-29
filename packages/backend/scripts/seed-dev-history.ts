/**
 * Fills the local dev database with a few weeks of synthetic usage history so
 * the dashboard, the trend chart, the focus panel and the case map look like a
 * student has trained for a while.
 *
 * Usage, from the repo root:
 *   pnpm --filter @app/backend seed:dev-history
 *   pnpm --filter @app/backend seed:dev-history --force
 *   pnpm --filter @app/backend seed:dev-history --count 12 --days 21 --seed 7
 *
 * The script writes to the default dev database (packages/backend/data/app.db,
 * or DATABASE_URL when set). It refuses to run when sessions already exist,
 * because the seeded history is meant to be the only usage in the database;
 * --force clears the previous sessions, feedback, drafts and scheduler state
 * first and leaves records, personas and embeddings alone.
 *
 * Everything runs offline: LLM_MOCK, DECISION_MOCK and REALTIME_MOCK are forced
 * and the provider keys are removed, so no real Groq, Jev or OpenAI request can
 * happen. Sessions go through the real module functions (createDraft,
 * startSession, sendStudentMessage, orderInvestigation, endSession), so
 * feedback, the session score, the scheduler profile, embeddings and the case
 * map stay consistent with what the app produces.
 *
 * About a quarter of the sessions (mostly early ones) are bad voice sessions:
 * low coverage, wrong or missing diagnosis, empty or shotgun next steps, no
 * empathy and lopsided talk time, so conversation balance gets a low score.
 * They use the real voice path (startVoiceCall on the realtime mock, patient
 * turns through emitMockPatientTranscript, submitVoiceAudio with a registered
 * transcriber mock that returns the student turns as timed segments).
 *
 * Backdating: a session is created and ended as usual, then its row, transcript
 * and test timestamps are moved into the past synchronously before the deferred
 * evaluation starts. Evaluation therefore stores the backdated duration and
 * timestamps and the session looks like it happened weeks ago.
 */

import path from "node:path";
import { asc, eq } from "drizzle-orm";
import {
  CHECKLIST_CATEGORIES,
  INVESTIGATIONS,
  essentialCostMinutes,
  findInvestigation,
  type CaseMap,
  type ChecklistItem,
  type Dashboard,
  type Feedback,
  type MedicalRecord,
  type Persona,
  type RecordInvestigation,
  type Session,
  type Transcription,
  type TranscriptionSegment,
  type Utterance,
} from "@app/shared";
import type {
  ChoiceAnswer,
  DecisionMockAnswer,
  DecisionQuestion,
  NoulAnswer,
} from "../src/decision/index.js";

const DEFAULT_COUNT = 25;
const DEFAULT_DAYS = 35;
const DEFAULT_SEED = 20261129;
const MINUTE_MS = 60_000;
const FEEDBACK_WAIT_MS = 20_000;
const FEEDBACK_POLL_MS = 20;

/** Any bytes work: the transcriber mock ignores the audio and answers the script. */
const DUMMY_VOICE_AUDIO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);

type Random = () => number;

type SessionKind = "text" | "voice";

type DiagnosisOutcome = "correct" | "partial" | "incorrect" | "missing";
type NextStepsStyle = "focused" | "partial" | "shotgun" | "empty";
type InvestigationPolicy = "essential" | "some" | "few" | "none";
interface CliOptions {
  force: boolean;
  count: number;
  days: number;
  seed: number;
}

function usage(): string {
  return [
    "Usage: seed-dev-history [--force] [--count N] [--days N] [--seed N]",
    "",
    "  --force     clear existing sessions, feedback, drafts and scheduler state first",
    "  --count N   number of sessions to create (default 25)",
    "  --days N    spread the sessions over the last N days (default 35)",
    "  --seed N    deterministic random seed (default 20261129)",
    "",
    "Environment: DATABASE_URL selects another SQLite file. LLM_MOCK, DECISION_MOCK",
    "and REALTIME_MOCK are always forced, so the script never calls a real provider.",
  ].join("\n");
}

function parsePositiveInt(value: string | undefined, option: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${option} needs a positive integer`);
  }

  return parsed;
}

function parseArgs(argv: string[]): CliOptions | undefined {
  const options: CliOptions = {
    force: false,
    count: DEFAULT_COUNT,
    days: DEFAULT_DAYS,
    seed: DEFAULT_SEED,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      return undefined;
    }

    if (arg === "--force") {
      options.force = true;
      continue;
    }

    if (arg === "--count" || arg === "--days" || arg === "--seed") {
      const value = argv[index + 1];
      index += 1;

      if (value === undefined) {
        throw new Error(`${arg} needs a value`);
      }

      if (arg === "--count") {
        options.count = parsePositiveInt(value, arg);
      } else if (arg === "--days") {
        options.days = parsePositiveInt(value, arg);
      } else {
        options.seed = parsePositiveInt(value, arg);
      }

      continue;
    }

    throw new Error(`Unknown option ${arg}`);
  }

  if (options.count > 60) {
    throw new Error("At most 60 sessions are supported; the history is meant to look plausible");
  }

  return options;
}

/** Small deterministic PRNG so a rerun with the same seed produces the same history. */
function mulberry32(seed: number): Random {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function pick<T>(items: readonly T[], random: Random): T {
  const chosen = items[Math.floor(random() * items.length)];

  if (chosen === undefined) {
    throw new Error("Cannot pick from an empty list");
  }

  return chosen;
}

function shuffle<T>(items: T[], random: Random): T[] {
  const copy = [...items];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = copy[index];
    const other = copy[swap];

    if (current === undefined || other === undefined) {
      continue;
    }

    copy[index] = other;
    copy[swap] = current;
  }

  return copy;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* -------------------------------------------------------------------------- */
/* Decision mock: quality profile answers                                     */
/* -------------------------------------------------------------------------- */

const TONES = ["empathic", "neutral", "dismissive", "rude", "irrelevant"] as const;
const NURSE_ELEMENTS = [
  "naming",
  "understanding",
  "respecting",
  "supporting",
  "exploring",
  "none",
] as const;
const DIAGNOSIS_MATCHES = ["correct", "partial", "incorrect"] as const;
const CORRECTNESS_CHOICES = ["correct", "partial", "incorrect"] as const;
const COMPLETENESS_CHOICES = ["complete", "partial", "incomplete"] as const;
const INDICATION_CHOICES = ["indicated", "defensible", "unnecessary"] as const;

function noulAnswer(probability: number): NoulAnswer {
  return { type: "noul", noul: probability };
}

function choiceAnswer<K extends string>(
  keys: readonly K[],
  chosen: K,
  probability: number,
): ChoiceAnswer<K> {
  const rest = (1 - probability) / Math.max(1, keys.length - 1);
  const probabilities = Object.fromEntries(
    keys.map((key) => [key, key === chosen ? probability : rest]),
  ) as Record<K, number>;

  return { type: "choice", choice: chosen, probabilities, confidence: probability };
}

const EMOTION_PATTERN =
  /\b(worried|worry|afraid|scared|frightened|anxious|nervous|concerned|concerns?|serious|upset|alone|burden|die|dying)\b/i;

/* -------------------------------------------------------------------------- */
/* Conversation planning                                                      */
/* -------------------------------------------------------------------------- */

/** Natural question per checklist category. Variants are used in order. */
const CATEGORY_QUESTIONS: Record<string, string[]> = {
  "current complaint": [
    "Can you tell me when the symptoms started and how they have changed since then?",
    "Does the pain or discomfort spread anywhere else, like your arm, jaw or back?",
    "Have you noticed any sweating, nausea or breathlessness along with it?",
    "Does anything make it better or worse, such as rest, food or walking?",
  ],
  "pre-existing conditions": [
    "Do you have any long-term conditions, such as diabetes, high blood pressure or heart problems?",
    "Has any other illness been diagnosed in the past few years?",
  ],
  medication: [
    "Which medicines do you take regularly, including anything you buy over the counter?",
    "Have you started or stopped any medicine in the last few weeks?",
  ],
  allergies: [
    "Do you have any allergies to medicines, food or anything else?",
    "Have you ever had a reaction to a medicine?",
  ],
  "family history": [
    "Does anyone in your family have heart problems, diabetes or similar conditions?",
    "Are there any illnesses that run in your family?",
  ],
  "social history": [
    "Do you smoke or drink alcohol, and roughly how much?",
    "How are things at home, and what do you do for work?",
  ],
  "gynecological/reproductive": [
    "When was your last period, and is there any chance you could be pregnant?",
    "Do you use any contraception at the moment?",
  ],
  "review of systems": [
    "Have you had any fever, weight loss, or changes in your appetite or sleep?",
    "Any problems with your breathing, digestion or passing urine?",
  ],
};

const UNCOVERED_QUESTIONS = [
  "Have you travelled anywhere in the last few weeks?",
  "How has your appetite been this week?",
  "Have you had any changes in your sleep recently?",
  "Do you have any questions for me so far?",
];

const EMPATHY_STATEMENTS = [
  "That sounds frightening. Take your time.",
  "I can see this is worrying you. We will go through it together.",
  "Thank you for telling me. That cannot have been easy.",
];

const WORRY_QUESTIONS = [
  "Is there anything that worries you about all this?",
  "What concerns you most at the moment?",
];

const RUDE_TURNS = [
  "Just answer the question, I do not have much time.",
  "Can we hurry up? I still have other patients.",
  "Whatever. Let us move on to the next point.",
];

const JARGON_TURNS = [
  "Any dyspnoea, syncope or palpitations since the onset?",
  "Any history of angina or a previous infarction?",
];

const INCORRECT_DIAGNOSES = [
  "Anxiety attack",
  "A muscle strain",
  "Gastro-oesophageal reflux disease",
  "A viral infection",
  "Iron deficiency anaemia",
  "A migraine",
];

const FOCUSED_NEXT_STEPS = [
  "Arrange the key blood tests and imaging today, start initial treatment, and refer to the right specialty for follow-up.",
  "Order the first-line investigations, start symptomatic treatment, and book a review with the appropriate clinic.",
];

const PARTIAL_NEXT_STEPS = [
  "Order the key blood tests today, start treatment, and refer to the right specialty. Also arrange a whole-body CT to be safe.",
  "Start initial treatment and refer to the right specialty, plus a broad panel of tumour markers.",
];

const SHOTGUN_NEXT_STEPS = [
  "Full blood count, CRP, liver and kidney function, chest X-ray, CT abdomen, ultrasound, echocardiogram, endoscopy, tumour markers, antibiotics, steroids and referral to every specialty.",
];

interface PlannedTurn {
  text: string;
  kind: "question" | "empathy" | "rude" | "jargon" | "filler";
  /** Checklist item ids this turn uncovers. */
  items: string[];
}

interface SessionProfile {
  index: number;
  kind: SessionKind;
  /** A deliberately bad conversation, used for the voice sessions. */
  bad: boolean;
  coverageTarget: number;
  rude: boolean;
  /** How often this student responds to the patient's emotions. */
  empathyMode: "none" | "all" | "alternate" | "sparse";
  jargon: boolean;
  diagnosis: DiagnosisOutcome;
  nextStepsStyle: NextStepsStyle;
  investigations: InvestigationPolicy;
  /** Plausible total duration goal in minutes, penalty included. */
  targetMinutes: number;
  turnCount: number;
  orderedCategories: boolean;
}

interface SessionPlan {
  profile: SessionProfile;
  turns: PlannedTurn[];
  turnByText: Map<string, number>;
  coverage: Map<number, string[]>;
}

interface LoadedRecord {
  id: string;
  chiefComplaint: string;
  diagnosis: string;
  checklist: ChecklistItem[];
  investigations: RecordInvestigation[];
  expectedDurationMinutes: number;
  hardLimitMinutes: number;
}

/**
 * A bad voice session: the student runs an interrogation, misses most of the
 * history, guesses wrong or does not commit to a diagnosis, and leaves the
 * next steps empty or unfocused. Conversation balance is scored in voice mode,
 * so the talk pattern is deliberately lopsided.
 */
function buildBadProfile(index: number, random: Random): SessionProfile {
  return {
    index,
    kind: "voice",
    bad: true,
    coverageTarget: 0.1 + random() * 0.15,
    // A rude turn keeps empathy low even when the patient never shows emotion.
    rude: true,
    empathyMode: "none",
    jargon: random() < 0.4,
    diagnosis: random() < 0.6 ? "incorrect" : "missing",
    nextStepsStyle: random() < 0.6 ? "empty" : "shotgun",
    investigations: random() < 0.5 ? "none" : "few",
    targetMinutes: 6 + Math.round(random() * 6),
    turnCount: 4 + Math.round(random() * 3),
    orderedCategories: false,
  };
}

function buildProfile(
  index: number,
  total: number,
  record: LoadedRecord,
  random: Random,
  bad: boolean,
): SessionProfile {
  if (bad) {
    return buildBadProfile(index, random);
  }

  const progress = total <= 1 ? 1 : index / (total - 1);
  const noise = (spread: number) => (random() - 0.5) * spread;

  const rude = index < 6 && random() < 0.28;
  // Empathy deliberately stays the weakest skill: some students keep missing
  // the patient's worries even after weeks of practice.
  const respondsToEmotion = !rude && random() < 0.3 + 0.45 * progress;
  const empathyRoll = random();
  const empathyMode: SessionProfile["empathyMode"] = !respondsToEmotion
    ? "none"
    : empathyRoll < 0.35
      ? "all"
      : empathyRoll < 0.75
        ? "alternate"
        : "sparse";
  // Text sessions keep a solid clinical floor: their topics must not turn into
  // weak points, or the focus circles would scatter over the whole map. The
  // improving trend comes from the communication skills instead, and the low
  // clinical scores are reserved for the bad voice sessions.
  const coverageTarget = clamp(0.72 + 0.14 * progress + noise(0.08), 0.65, 0.9);
  const diagnosis: DiagnosisOutcome = "correct";
  const nextStepsStyle: NextStepsStyle = "focused";
  const investigationRoll = random();
  const investigations: InvestigationPolicy =
    investigationRoll < 0.25 + 0.3 * progress
      ? "essential"
      : investigationRoll < 0.65
        ? "some"
        : investigationRoll < 0.85
          ? "few"
          : "none";
  const durationFactor = 1.4 - 0.35 * progress + noise(0.35);
  const targetMinutes = clamp(
    Math.round(record.expectedDurationMinutes * durationFactor),
    6,
    20,
  );
  const turnCount = clamp(6 + Math.round(4 * progress) + Math.round(noise(2)), 6, 12);

  return {
    index,
    kind: "text",
    bad: false,
    coverageTarget,
    rude,
    empathyMode,
    jargon: index % 6 === 4 || random() < 0.08,
    diagnosis,
    nextStepsStyle,
    investigations,
    targetMinutes,
    turnCount,
    orderedCategories: random() < 0.55 + 0.4 * progress,
  };
}

function effectiveChecklist(record: LoadedRecord, standard: ChecklistItem[]): ChecklistItem[] {
  return [...record.checklist, ...standard];
}

/**
 * Chooses the turns of one session: category questions that uncover the
 * selected checklist items, a few empathy statements, and (for weak sessions)
 * uncovered and repeated questions.
 */
function buildPlan(
  profile: SessionProfile,
  checklist: ChecklistItem[],
  random: Random,
): SessionPlan {
  const byCategory = new Map<string, ChecklistItem[]>();

  for (const item of checklist) {
    const items = byCategory.get(item.category) ?? [];
    items.push(item);
    byCategory.set(item.category, items);
  }

  // Two categories stay weak on purpose, so the dashboard gaps tab always has
  // something to show and the focus panel is not empty.
  const weakCategories = new Set(["social history", "review of systems"]);
  const coveredByCategory = new Map<string, ChecklistItem[]>();

  for (const [category, items] of byCategory) {
    const probability = weakCategories.has(category)
      ? profile.coverageTarget * 0.35
      : profile.coverageTarget;
    const covered = items.filter((item) => random() < probability);

    if (covered.length > 0) {
      coveredByCategory.set(category, covered);
    }
  }

  // Always ask about the presenting complaint, otherwise the case looks ignored.
  const complaintItems = byCategory.get("current complaint") ?? [];

  if (complaintItems.length > 0 && !coveredByCategory.has("current complaint")) {
    coveredByCategory.set("current complaint", complaintItems.slice(0, 1));
  }

  // Keep the covered share close to the profile target. The per-item rolls
  // alone can land well below it on records full of weak-category items, which
  // would drag a text session's clinical score into weak-topic territory.
  const targetCovered = Math.max(1, Math.round(profile.coverageTarget * checklist.length));
  const coveredIds = new Set([...coveredByCategory.values()].flat().map((item) => item.id));

  if (coveredIds.size > targetCovered) {
    const droppable = [...coveredByCategory.values()]
      .flat()
      .filter((item) => item.id !== complaintItems[0]?.id)
      .sort(
        (left, right) =>
          Number(weakCategories.has(right.category)) - Number(weakCategories.has(left.category)),
      );

    for (const item of droppable) {
      if (coveredIds.size <= targetCovered) {
        break;
      }

      coveredIds.delete(item.id);
    }
  } else if (coveredIds.size < targetCovered) {
    const extras = shuffle(
      checklist.filter((item) => !coveredIds.has(item.id)),
      random,
    )
      .sort(
        (left, right) =>
          Number(weakCategories.has(left.category)) - Number(weakCategories.has(right.category)),
      )
      .slice(0, targetCovered - coveredIds.size);

    for (const item of extras) {
      coveredIds.add(item.id);
    }
  }

  // Rebuild from the checklist, not from coveredByCategory: top-up extras live
  // only in coveredIds.
  const kept = checklist.filter((item) => coveredIds.has(item.id));
  coveredByCategory.clear();

  for (const item of kept) {
    const items = coveredByCategory.get(item.category) ?? [];
    items.push(item);
    coveredByCategory.set(item.category, items);
  }

  const ordered = (CHECKLIST_CATEGORIES as readonly string[]).filter((category) =>
    coveredByCategory.has(category),
  );
  const categoryOrder = profile.orderedCategories ? ordered : shuffle(ordered, random);
  const turns: PlannedTurn[] = [];
  const usedTexts = new Set<string>();

  const uniqueText = (text: string): string => {
    if (!usedTexts.has(text.toLowerCase())) {
      usedTexts.add(text.toLowerCase());
      return text;
    }

    const prefixes = [
      "Sorry, let me ask again: ",
      "Just to be sure: ",
      "Going back to that: ",
    ];
    const prefix = prefixes[Math.floor(random() * prefixes.length)] ?? prefixes[0];
    const candidate = `${prefix}${text}`.replace(/\?$/, "?");

    usedTexts.add(candidate.toLowerCase());

    return candidate;
  };

  for (const category of categoryOrder) {
    const covered = coveredByCategory.get(category) ?? [];
    const templates = CATEGORY_QUESTIONS[category] ?? [];
    const questionCount = Math.min(
      templates.length,
      Math.max(1, Math.ceil(covered.length / 2)),
    );
    const chunk = Math.ceil(covered.length / questionCount);

    for (let question = 0; question < questionCount; question += 1) {
      const template = templates[question % templates.length];

      if (!template) {
        continue;
      }

      turns.push({
        text: uniqueText(template),
        kind: "question",
        items: covered.slice(question * chunk, (question + 1) * chunk).map((item) => item.id),
      });
    }
  }

  const questionTurnCount = turns.length;

  if (profile.empathyMode !== "none") {
    const position = Math.min(turns.length, 2);
    turns.splice(position, 0, {
      text: uniqueText(pick(EMPATHY_STATEMENTS, random)),
      kind: "empathy",
      items: [],
    });
  }

  if (profile.rude) {
    const position = Math.min(turns.length, 1);
    turns.splice(position, 0, {
      text: uniqueText(pick(RUDE_TURNS, random)),
      kind: "rude",
      items: [],
    });
  }

  if (profile.jargon) {
    turns.push({
      text: uniqueText(pick(JARGON_TURNS, random)),
      kind: "jargon",
      items: [],
    });
  }

  // A student who is still learning asks a few questions that go nowhere and
  // repeats one he already asked.
  const extraQuestions = Math.round((1 - profile.coverageTarget) * 2);

  for (let extra = 0; extra < extraQuestions; extra += 1) {
    turns.push({
      text: uniqueText(pick(UNCOVERED_QUESTIONS, random)),
      kind: "filler",
      items: [],
    });
  }

  if (!profile.orderedCategories && turns.length > 2) {
    const question = turns[1];

    if (question?.kind === "question") {
      turns.push({ text: uniqueText(question.text), kind: "question", items: [] });
    }
  }

  if (profile.empathyMode === "alternate" || profile.empathyMode === "sparse") {
    const worryQuestion = turns.length > 3;
    const position = Math.min(1, Math.max(0, turns.length - 1));

    if (worryQuestion) {
      turns.splice(position, 0, {
        text: uniqueText(pick(WORRY_QUESTIONS, random)),
        kind: "empathy",
        items: [],
      });
    }
  }

  // Keep every turn that uncovers a checklist item: dropping those would make
  // the clinical score drift below the target. The conversation grows to fit
  // the planned coverage, and fillers and empathy statements go first.
  const turnBudget = Math.max(profile.turnCount, questionTurnCount);
  const trimmed = [...turns];

  while (trimmed.length > turnBudget) {
    let fillerIndex = -1;

    for (let index = trimmed.length - 1; index >= 0; index -= 1) {
      const kind = trimmed[index]?.kind;

      if (kind === "filler" || kind === "empathy") {
        fillerIndex = index;
        break;
      }
    }

    if (fillerIndex === -1) {
      break;
    }

    trimmed.splice(fillerIndex, 1);
  }

  if (trimmed.length > turnBudget) {
    trimmed.length = turnBudget;
  }

  while (trimmed.length < turnBudget) {
    trimmed.push({
      text: uniqueText(pick(UNCOVERED_QUESTIONS, random)),
      kind: "filler",
      items: [],
    });
  }

  const turnByText = new Map<string, number>();
  const coverage = new Map<number, string[]>();

  trimmed.forEach((turn, index) => {
    turnByText.set(turn.text, index);

    if (turn.items.length > 0) {
      coverage.set(index, turn.items);
    }
  });

  return { profile, turns: trimmed, turnByText, coverage };
}

/**
 * The deliberately bad sessions: most of them early, a couple later, so the
 * trend still improves while the radar keeps a weak conversation-balance axis.
 * Only voice sessions are used for these, because conversation balance is only
 * scored when the utterances carry voice timings.
 */
function badSessionIndexes(count: number): Set<number> {
  if (count < 4) {
    return new Set();
  }

  const share = Math.max(1, Math.round(count * 0.26));
  const early = Math.ceil(share * 0.7);
  const late = share - early;
  const indexes: number[] = [];

  for (let slot = 0; slot < early; slot += 1) {
    indexes.push(Math.round((slot * count * 0.35) / Math.max(1, early)));
  }

  for (let slot = 0; slot < late; slot += 1) {
    indexes.push(Math.round(count * 0.6 + (slot * count * 0.3) / Math.max(1, late - 1)));
  }

  return new Set(indexes.filter((index) => index >= 0 && index < count));
}

/* -------------------------------------------------------------------------- */
/* Record planning                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Coherent neighbourhoods for the bad sessions. The records must carry every
 * topic in `must`, so their topic patterns become weak points that sit close
 * together in the embedding space instead of scattering the focus model.
 */
const FOCUS_REGIONS: { name: string; must: string[] }[] = [
  { name: "abdomen", must: ["gastroenterology", "acute abdominal pain"] },
  { name: "chest", must: ["pulmonology", "acute chest pain"] },
  { name: "neuro", must: ["neurology", "stroke"] },
];

interface PlannedRecord {
  id: string;
  topics: string[];
  vector: number[] | undefined;
  x: number;
  y: number;
}

function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  const length = Math.min(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }

  return leftNorm === 0 || rightNorm === 0 ? 0 : dot / Math.sqrt(leftNorm * rightNorm);
}

function countTopics(records: PlannedRecord[]): Map<string, number> {
  const counts = new Map<string, number>();

  for (const record of records) {
    for (const topic of record.topics) {
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }

  return counts;
}

/**
 * Bad records come from the focus regions, round robin, rarest topics first.
 * Rare topics keep each weak point close to the records that carry it, which
 * is what gives the map tight circles.
 */
function chooseBadRecords(records: PlannedRecord[], wanted: number): PlannedRecord[] {
  if (wanted <= 0) {
    return [];
  }

  const counts = countTopics(records);
  const rarity = (record: PlannedRecord): number =>
    record.topics.reduce((sum, topic) => sum + (counts.get(topic) ?? 0), 0);
  const queues = FOCUS_REGIONS.map((region) =>
    records
      .filter((record) => region.must.every((topic) => record.topics.includes(topic)))
      .sort((left, right) => rarity(left) - rarity(right) || left.id.localeCompare(right.id)),
  );
  const chosen: PlannedRecord[] = [];
  let advanced = true;

  while (chosen.length < wanted && advanced) {
    advanced = false;

    for (const queue of queues) {
      const next = queue.find((candidate) => !chosen.includes(candidate));

      if (next) {
        chosen.push(next);
        advanced = true;
      }

      if (chosen.length >= wanted) {
        break;
      }
    }
  }

  if (chosen.length < wanted) {
    const rest = records
      .filter((record) => !chosen.includes(record))
      .sort((left, right) => rarity(left) - rarity(right) || left.id.localeCompare(right.id));
    chosen.push(...rest.slice(0, wanted - chosen.length));
  }

  return chosen.slice(0, wanted);
}

/**
 * Text sessions avoid the bad regions: records semantically close to a bad
 * record are dropped, and the rest are spread over the map with farthest-point
 * sampling so the good history covers the whole space.
 */
function chooseTextRecords(
  records: PlannedRecord[],
  bad: PlannedRecord[],
  wanted: number,
): PlannedRecord[] {
  const badIds = new Set(bad.map((record) => record.id));
  const badVectors = bad.flatMap((record) => (record.vector ? [record.vector] : []));
  const scored = records
    .filter((record) => !badIds.has(record.id))
    .map((record) => ({
      record,
      proximity: record.vector
        ? Math.max(0, ...badVectors.map((vector) => cosineSimilarity(record.vector ?? [], vector)))
        : 0,
    }));
  const distinct = scored.filter((entry) => entry.proximity < 0.7);
  const pool = (distinct.length >= wanted ? distinct : scored).map((entry) => entry.record);

  if (pool.length === 0) {
    return [];
  }

  const anchors = bad.map((record) => ({ x: record.x, y: record.y }));
  const anchorDistance = (record: PlannedRecord): number =>
    anchors.length === 0
      ? 0
      : Math.min(...anchors.map((anchor) => Math.hypot(record.x - anchor.x, record.y - anchor.y)));

  let first = pool[0];

  if (!first) {
    return [];
  }

  for (const candidate of pool) {
    if (anchorDistance(candidate) > anchorDistance(first)) {
      first = candidate;
    }
  }

  const selected: PlannedRecord[] = [first];

  while (selected.length < wanted && selected.length < pool.length) {
    let best: PlannedRecord | undefined;
    let bestDistance = -1;

    for (const candidate of pool) {
      if (selected.includes(candidate)) {
        continue;
      }

      const nearest = Math.min(
        anchorDistance(candidate),
        ...selected.map((other) => Math.hypot(candidate.x - other.x, candidate.y - other.y)),
      );

      if (nearest > bestDistance) {
        bestDistance = nearest;
        best = candidate;
      }
    }

    if (!best) {
      break;
    }

    selected.push(best);
  }

  return selected;
}

/* -------------------------------------------------------------------------- */
/* Answers for the seeded history                                             */
/* -------------------------------------------------------------------------- */

interface ActiveAnswers {
  plan: SessionPlan;
  essentialTestNames: Set<string>;
  abnormalTestNames: Set<string>;
}

let activeAnswers: ActiveAnswers | undefined;

function toneFor(plan: SessionPlan, index: number): (typeof TONES)[number] {
  const turn = plan.turns[index];

  if (turn?.kind === "rude") {
    return "rude";
  }

  return plan.profile.empathyMode === "none" ? "neutral" : "empathic";
}

function nurseFor(plan: SessionPlan, index: number): (typeof NURSE_ELEMENTS)[number] {
  const mode = plan.profile.empathyMode;

  if (mode === "none") {
    return "none";
  }

  if (mode === "alternate" && index % 2 === 1) {
    return "none";
  }

  if (mode === "sparse" && index % 3 !== 0) {
    return "none";
  }

  return plan.turns[index]?.kind === "empathy" ? "supporting" : "exploring";
}

function historyAnswers(
  state: Record<string, unknown>,
  questions: Record<string, DecisionQuestion>,
  active: ActiveAnswers,
): Partial<Record<string, DecisionMockAnswer>> | undefined {
  const role = asString(state.role);
  const plan = active.plan;

  if (role === "student-turn") {
    const turn = asObject(state.studentTurn);
    const text = asString(turn?.text) ?? "";
    const index = plan.turnByText.get(text);

    if (index === undefined) {
      return undefined;
    }

    const answers: Record<string, DecisionMockAnswer> = {
      tone: choiceAnswer(TONES, toneFor(plan, index), 0.9),
      nurse: choiceAnswer(NURSE_ELEMENTS, nurseFor(plan, index), 0.9),
      unexplainedJargon: noulAnswer(plan.profile.jargon ? 0.9 : 0.05),
    };
    const covered = new Set(plan.coverage.get(index) ?? []);

    for (const id of Object.keys(questions)) {
      if (!id.startsWith("covers:")) {
        continue;
      }

      const itemId = id.slice("covers:".length);
      answers[id] = noulAnswer(covered.has(itemId) ? 0.95 : 0.05);
    }

    return answers;
  }

  if (role === "patient-turn") {
    const turn = asObject(state.patientTurn);
    const text = asString(turn?.text) ?? "";
    const isEmotional = EMOTION_PATTERN.test(text);

    return { isEmotional: noulAnswer(isEmotional ? 0.9 : 0.05) };
  }

  if (role === "diagnosis") {
    const outcome = plan.profile.diagnosis;

    if (outcome === "missing") {
      return undefined;
    }

    return {
      diagnosis: choiceAnswer(DIAGNOSIS_MATCHES, outcome, outcome === "partial" ? 0.8 : 0.9),
    };
  }

  if (role === "next-steps") {
    const style = plan.profile.nextStepsStyle;
    const correctness =
      style === "focused" ? "correct" : style === "partial" ? "partial" : "incorrect";
    const completeness =
      style === "focused" ? "complete" : style === "partial" ? "partial" : "incomplete";

    return {
      correctness: choiceAnswer(CORRECTNESS_CHOICES, correctness, 0.9),
      completeness: choiceAnswer(COMPLETENESS_CHOICES, completeness, 0.9),
    };
  }

  if (role === "investigation") {
    const test = asObject(state.test);
    const name = asString(test?.name) ?? "";
    const important = active.essentialTestNames.has(name) || active.abnormalTestNames.has(name);
    const indication = important
      ? "indicated"
      : name.length % 4 === 0
        ? "unnecessary"
        : "defensible";

    return { indication: choiceAnswer(INDICATION_CHOICES, indication, 0.8) };
  }

  return undefined;
}

function historyDecisionMock(
  state: unknown,
  questions: Record<string, DecisionQuestion>,
): Partial<Record<string, DecisionMockAnswer>> | undefined {
  const record = asObject(state);
  const active = activeAnswers;

  if (!record || !active) {
    return undefined;
  }

  return historyAnswers(record, questions, active);
}

/* -------------------------------------------------------------------------- */
/* Session content helpers                                                    */
/* -------------------------------------------------------------------------- */

function partialDiagnosis(diagnosis: string): string {
  const words = diagnosis.split(/\s+/).filter(Boolean);
  const tail = words.slice(-2).join(" ");

  return tail.length > 0 ? `${tail} of uncertain cause` : diagnosis;
}

function nextStepsText(style: NextStepsStyle, random: Random): string | undefined {
  switch (style) {
    case "focused":
      return pick(FOCUSED_NEXT_STEPS, random);
    case "partial":
      return pick(PARTIAL_NEXT_STEPS, random);
    case "shotgun":
      return SHOTGUN_NEXT_STEPS[0];
    case "empty":
      return undefined;
  }
}

function diagnosisText(outcome: DiagnosisOutcome, diagnosis: string, index: number): string | undefined {
  switch (outcome) {
    case "correct":
      return diagnosis;
    case "partial":
      return partialDiagnosis(diagnosis);
    case "incorrect":
      return INCORRECT_DIAGNOSES[index % INCORRECT_DIAGNOSES.length];
    case "missing":
      return undefined;
  }
}

function chooseInvestigations(
  record: LoadedRecord,
  profile: SessionProfile,
  random: Random,
): string[] {
  const essential = record.investigations.filter((entry) => entry.essential).map((entry) => entry.testId);
  const abnormal = record.investigations
    .filter((entry) => entry.abnormal && !entry.essential)
    .map((entry) => entry.testId);
  const catalogue = INVESTIGATIONS.map((test) => test.id).filter(
    (id) => !essential.includes(id) && !abnormal.includes(id),
  );

  switch (profile.investigations) {
    case "essential":
      return [...new Set([...essential, ...abnormal])].slice(0, 3);
    case "some":
      return [...new Set([...essential.slice(0, 1), ...shuffle(catalogue, random).slice(0, 2)])];
    case "few":
      return shuffle(catalogue, random).slice(0, 1);
    case "none":
      return [];
  }
}

function investigationCost(testIds: string[]): number {
  return testIds.reduce((total, id) => total + (findInvestigation(id)?.costMinutes ?? 0), 0);
}

/* -------------------------------------------------------------------------- */
/* Main                                                                       */
/* -------------------------------------------------------------------------- */

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (!options) {
    return;
  }

  // Offline only: no real Groq, Jev or OpenAI request may leave the process.
  process.env.LLM_MOCK = "1";
  process.env.DECISION_MOCK = "1";
  process.env.REALTIME_MOCK = "1";
  process.env.TEST = "0";
  delete process.env.GROQ_API_KEY;
  delete process.env.TYPESAFE_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.DEV_MODE;

  const random = mulberry32(options.seed);

  const { db } = await import("../src/db/client.js");
  const schema = await import("../src/db/schema.js");
  const { seedIfEmpty } = await import("../src/import/index.js");
  const { syncEmbeddings, loadVectors, loadMapCoordinates } = await import("../src/embedding/index.js");
  const { standardChecklist } = await import("../src/evaluation/index.js");
  const { getFeedback } = await import("../src/evaluation/index.js");
  const {
    createDraft,
    endSession,
    orderInvestigation,
    resetVoiceRuntime,
    sendStudentMessage,
    startSession,
    startVoiceCall,
    submitVoiceAudio,
    SIMULATED_SDP_OFFER,
  } = await import("../src/session/index.js");
  const { emitMockPatientTranscript, getMockCalls } = await import("../src/realtime/index.js");
  const { runPatientTurn } = await import("../src/runner/index.js");
  const { registerMockHandler } = await import("../src/llm/index.js");
  const { registerDecisionMockHandler } = await import("../src/decision/index.js");
  const { getCaseMap, updateProfileAfterFeedback } = await import("../src/scheduler/index.js");
  const { buildDashboard } = await import("../src/dashboard/index.js");

  const databasePath = process.env.DATABASE_URL ?? path.resolve("data/app.db");

  const countSessions = (): number =>
    db.select({ id: schema.sessions.id }).from(schema.sessions).all().length;

  let unregister: (() => void) | undefined;
  let unregisterTranscriber: (() => void) | undefined;
  let originalInfo: typeof console.info | undefined;

  try {
    const existing = countSessions();

    if (existing > 0 && !options.force) {
      throw new Error(
        `The database already holds ${existing} session(s). Pass --force to replace the synthetic history, ` +
          "or delete the database file to start from scratch.",
      );
    }

    if (existing > 0) {
      db.delete(schema.feedback).run();
      db.delete(schema.sessionInvestigations).run();
      db.delete(schema.utterances).run();
      db.delete(schema.sessions).run();
      db.delete(schema.sessionDrafts).run();
      db.delete(schema.studentProfile).run();
      console.log(`[seed] cleared ${existing} existing session(s) and the scheduler profile`);
    }

    await seedIfEmpty();
    await syncEmbeddings();

    unregister = registerDecisionMockHandler(historyDecisionMock);

    // The session module logs one line per mood assessment on stdout; the
    // synthetic run has hundreds of them and they hide the progress lines.
    originalInfo = console.info;
    console.info = () => undefined;

    const now = Date.now();
    const slots = buildSlots(options.count, options.days, random, now);
    const badIndexes = badSessionIndexes(slots.length);
    const created: Array<{
      sessionId: string;
      startedAt: number;
      score: number | null;
      kind: SessionKind;
      bad: boolean;
      balance: number | null;
    }> = [];

    // The transcriber mock answers with the segments of the voice session that
    // is uploading its recording right now.
    let activeVoiceSegments: TranscriptionSegment[] = [];
    unregisterTranscriber = registerMockHandler("transcriber", () => ({
      text: activeVoiceSegments.map((segment) => segment.text).join(" "),
      segments: activeVoiceSegments,
    }));

    // Every session gets an explicit pair: bad sessions sit in coherent focus
    // regions, text sessions spread over the rest of the map, and no record is
    // played twice so each poor session stays visible on the case map.
    const { vectors } = loadVectors("record");
    const { points: coordinates } = loadMapCoordinates();
    const plannedRecords: PlannedRecord[] = db
      .select({ id: schema.records.id, topics: schema.records.topics })
      .from(schema.records)
      .all()
      .flatMap((row) => {
        const xy = coordinates.get(row.id);

        if (!xy) {
          return [];
        }

        return [
          { id: row.id, topics: row.topics, vector: vectors.get(row.id), x: xy[0], y: xy[1] },
        ];
      });
    const personaIds = db
      .select({ id: schema.personas.id })
      .from(schema.personas)
      .orderBy(asc(schema.personas.id))
      .all()
      .map((row) => row.id);
    const badRecords = chooseBadRecords(plannedRecords, badIndexes.size);
    const textRecords = chooseTextRecords(
      plannedRecords,
      badRecords,
      slots.length - badIndexes.size,
    );
    const badRecordByIndex = new Map<number, PlannedRecord>();
    [...badIndexes]
      .sort((left, right) => left - right)
      .forEach((slotIndex, position) => {
        const record = badRecords[position];

        if (record) {
          badRecordByIndex.set(slotIndex, record);
        }
      });
    const playedRecords = new Set<string>();
    let textRecordCursor = 0;

    const nextTextRecord = (): PlannedRecord => {
      const record = textRecords[textRecordCursor];
      textRecordCursor += 1;

      if (!record) {
        throw new Error("Not enough unplayed records for the text sessions");
      }

      return record;
    };

    if (personaIds.length === 0) {
      throw new Error("The database has no personas to pair the records with");
    }

    /**
     * Moves a finished session into the past. It must run synchronously after
     * `endSession` so the deferred evaluation reads the backdated duration and
     * timestamps.
     */
    const backdate = (
      sessionId: string,
      startedAt: number,
      wallMs: number,
      options: { preserveDurations?: boolean } = {},
    ): void => {
      const lines = db
        .select({
          id: schema.utterances.id,
          startMs: schema.utterances.startMs,
          endMs: schema.utterances.endMs,
        })
        .from(schema.utterances)
        .where(eq(schema.utterances.sessionId, sessionId))
        .all();
      const tests = db
        .select({
          id: schema.sessionInvestigations.id,
          orderedAtMs: schema.sessionInvestigations.orderedAtMs,
        })
        .from(schema.sessionInvestigations)
        .where(eq(schema.sessionInvestigations.sessionId, sessionId))
        .all();
      const lastEndMs = lines.reduce((latest, line) => Math.max(latest, line.endMs), 1);
      const scale = (wallMs * 0.9) / Math.max(1, lastEndMs);
      const offsetMs = Math.min(30_000, Math.round(wallMs * 0.05));

      db.update(schema.sessions)
        .set({ startedAt, endedAt: startedAt + wallMs })
        .where(eq(schema.sessions.id, sessionId))
        .run();

      for (const line of lines) {
        const startMs = offsetMs + Math.round(line.startMs * scale);
        // Voice keeps its recorded speaking time: the backdating spreads the
        // turns over the wall clock without stretching what either side said.
        const endMs = options.preserveDurations
          ? startMs + Math.max(500, line.endMs - line.startMs)
          : Math.max(startMs, offsetMs + Math.round(line.endMs * scale));

        db.update(schema.utterances)
          .set({ startMs, endMs })
          .where(eq(schema.utterances.id, line.id))
          .run();
      }

      for (const test of tests) {
        const orderedAtMs = Math.min(
          Math.max(0, wallMs - 60_000),
          offsetMs + Math.round(test.orderedAtMs * scale),
        );

        db.update(schema.sessionInvestigations)
          .set({ orderedAtMs })
          .where(eq(schema.sessionInvestigations.id, test.id))
          .run();
      }
    };

    /**
     * Runs a voice call the way the app does: the realtime mock answers the SDP
     * offer, patient turns arrive as sideband transcripts, and the student audio
     * is transcribed afterwards. The mock transcriber returns the planned
     * student segments with their speaking times, which is what makes the
     * conversation balance lopsided.
     */
    const runVoiceSession = async (input: {
      session: Session;
      plan: SessionPlan;
      record: MedicalRecord;
      persona: Persona;
      testIds: string[];
      random: Random;
      startedAt: number;
      wallMs: number;
      suspectedDiagnosis?: string;
      nextSteps?: string;
    }): Promise<void> => {
      const { session, plan, record, persona, testIds, random, startedAt, wallMs } = input;
      const { sdpAnswer } = await startVoiceCall(session.id, SIMULATED_SDP_OFFER);
      void sdpAnswer;

      const callId = getMockCalls().at(-1)?.callId;

      if (!callId) {
        throw new Error("The mocked realtime call did not register a call id.");
      }

      for (const testId of testIds) {
        try {
          orderInvestigation(session.id, testId);
        } catch (error) {
          console.warn(
            `[seed] could not order ${testId} in session ${session.id}: ` +
              (error instanceof Error ? error.message : String(error)),
          );
        }
      }

      const segments: TranscriptionSegment[] = [];
      const history: Utterance[] = [];
      let cursorMs = 2_000;

      for (const [turnIndex, turn] of plan.turns.entries()) {
        let reply = "";

        for await (const token of runPatientTurn({
          record,
          persona,
          session,
          history,
          studentMessage: turn.text,
        })) {
          reply += token;
        }

        const patientText = reply.trim() || "I am not sure, doctor.";
        // The student holds long interrogating turns while the patient barely
        // gets a few words in: the conversation balance score collapses.
        const studentMs = 18_000 + Math.round(random() * 10_000);
        const patientMs = 5_000 + Math.round(random() * 2_500);
        const studentStartMs = cursorMs;
        const studentEndMs = studentStartMs + studentMs;

        segments.push({
          start: studentStartMs / 1000,
          end: studentEndMs / 1000,
          text: turn.text,
        });
        history.push({
          id: `voice-${turnIndex}-student`,
          sessionId: session.id,
          speaker: "student",
          text: turn.text,
          startMs: studentStartMs,
          endMs: studentEndMs,
        });

        const patientStartMs = studentEndMs + 800;
        const patientEndMs = patientStartMs + patientMs;

        emitMockPatientTranscript(callId, patientText, {
          startedAtMs: session.startedAt + patientStartMs,
          endedAtMs: session.startedAt + patientEndMs,
        });
        history.push({
          id: `voice-${turnIndex}-patient`,
          sessionId: session.id,
          speaker: "patient",
          text: patientText,
          startMs: patientStartMs,
          endMs: patientEndMs,
        });

        cursorMs = patientEndMs + 800;
      }

      // Uploading while the session is still active only stores the transcript;
      // ending it afterwards starts the evaluation exactly once.
      activeVoiceSegments = segments;

      try {
        await submitVoiceAudio(session.id, {
          audio: DUMMY_VOICE_AUDIO,
          filename: "seeded-call.webm",
          mimeType: "audio/webm",
          offsetMs: 0,
        });
      } finally {
        activeVoiceSegments = [];
      }

      endSession(session.id, "student", input.suspectedDiagnosis, input.nextSteps);
      backdate(session.id, startedAt, wallMs, { preserveDurations: true });
    };

    for (const [index, slot] of slots.entries()) {
      const bad = badIndexes.has(index);
      const plannedRecord = bad ? badRecordByIndex.get(index) : nextTextRecord();

      if (!plannedRecord) {
        throw new Error(`No record planned for session ${index + 1}`);
      }

      if (playedRecords.has(plannedRecord.id)) {
        throw new Error(`Record ${plannedRecord.id} would be played twice`);
      }

      playedRecords.add(plannedRecord.id);

      const personaId = personaIds[index % personaIds.length];

      if (!personaId) {
        throw new Error(`No persona for session ${index + 1}`);
      }

      const draft = await createDraft({
        pair: { recordId: plannedRecord.id, personaId },
      });
      const session = await startSession({ draftId: draft.id, mode: bad ? "voice" : "text" });
      const recordRow = db
        .select()
        .from(schema.records)
        .where(eq(schema.records.id, session.recordId))
        .get();

      if (!recordRow) {
        throw new Error(`Record ${session.recordId} disappeared before the session ran`);
      }

      const record: LoadedRecord = recordRow;
      const checklist = effectiveChecklist(recordRow, standardChecklist(recordRow));
      // Per-session stream: the profile and the plan do not shift when the
      // scheduler happens to draw a different case.
      const sessionRandom = mulberry32(options.seed + (index + 1) * 7919);
      const profile = buildProfile(index, slots.length, record, sessionRandom, bad);
      const plan = buildPlan(profile, checklist, sessionRandom);
      const testIds = chooseInvestigations(record, profile, sessionRandom);
      const penaltyMinutes = investigationCost(testIds);
      const expectedMinutes =
        record.expectedDurationMinutes + essentialCostMinutes(record.investigations);
      // Every fifth session ran long: the student kept talking after the
      // history was complete. That is what makes time effectiveness vary.
      const slowSession = sessionRandom() < 0.2;
      const targetMinutes = slowSession
        ? clamp(Math.round(expectedMinutes + 1 + sessionRandom() * 4), 6, 20)
        : profile.targetMinutes;
      const wallMinutes = Math.max(
        4,
        Math.min(record.hardLimitMinutes - 1, targetMinutes - penaltyMinutes),
      );
      const wallMs = wallMinutes * MINUTE_MS;
      const important = record.investigations;
      const essentialTestNames = new Set(
        important
          .filter((entry) => entry.essential)
          .map((entry) => findInvestigation(entry.testId)?.name ?? entry.testId),
      );
      const abnormalTestNames = new Set(
        important
          .filter((entry) => entry.abnormal)
          .map((entry) => findInvestigation(entry.testId)?.name ?? entry.testId),
      );
      const suspectedDiagnosis = diagnosisText(profile.diagnosis, record.diagnosis, index);
      const nextSteps = nextStepsText(profile.nextStepsStyle, sessionRandom);

      activeAnswers = { plan, essentialTestNames, abnormalTestNames };

      if (profile.kind === "voice") {
        const personaRow = db
          .select()
          .from(schema.personas)
          .where(eq(schema.personas.id, session.personaId))
          .get();

        if (!personaRow) {
          throw new Error(`Persona ${session.personaId} disappeared before the session ran`);
        }

        await runVoiceSession({
          session,
          plan,
          record: recordRow,
          persona: personaRow,
          testIds,
          random: sessionRandom,
          startedAt: slot.startedAt,
          wallMs,
          suspectedDiagnosis,
          nextSteps,
        });
      } else {
        for (const testId of testIds) {
          try {
            orderInvestigation(session.id, testId);
          } catch (error) {
            console.warn(
              `[seed] could not order ${testId} in session ${session.id}: ` +
                (error instanceof Error ? error.message : String(error)),
            );
          }
        }

        for (const turn of plan.turns) {
          for await (const _event of sendStudentMessage(session.id, turn.text)) {
            // The seeded history does not need the streamed tokens or mood events.
          }
        }

        endSession(session.id, "student", suspectedDiagnosis, nextSteps);
        backdate(session.id, slot.startedAt, wallMs);
      }

      const feedback = await waitForFeedback(getFeedback, session.id);
      updateProfileAfterFeedback(feedback);
      activeAnswers = undefined;

      const balance =
        feedback.metrics.find((metric) => metric.key === "conversationBalance")?.score ?? null;

      created.push({
        sessionId: session.id,
        startedAt: slot.startedAt,
        score: feedback.score?.total ?? null,
        kind: profile.kind,
        bad,
        balance,
      });

      console.log(
        `[seed] ${index + 1}/${slots.length} ${formatDate(slot.startedAt)} ` +
          `${profile.kind}${bad ? " (bad)" : ""} | ${record.chiefComplaint.slice(0, 36)} | ` +
          `${wallMinutes + penaltyMinutes} min, ${plan.turns.length} turns, ` +
          `${[...plan.coverage.values()].flat().length}/${checklist.length} planned, ` +
          `score ${feedback.score?.total ?? "n/a"}` +
          (balance === null ? "" : `, balance ${balance}`),
      );
    }

    await syncEmbeddings({ reproject: true });

    printSummary(
      created,
      buildDashboard(),
      getCaseMap(),
      databasePath,
      options,
      wallClockRange(created),
    );
  } finally {
    activeAnswers = undefined;
    unregister?.();
    unregisterTranscriber?.();

    if (originalInfo) {
      console.info = originalInfo;
    }

    resetVoiceRuntime();
    db.$client.close();
  }
}

function wallClockRange(created: Array<{ startedAt: number }>): { first: number; last: number } | null {
  if (created.length === 0) {
    return null;
  }

  const times = created.map((entry) => entry.startedAt).sort((a, b) => a - b);
  const first = times[0];
  const last = times[times.length - 1];

  return first === undefined || last === undefined ? null : { first, last };
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 16).replace("T", " ");
}

function buildSlots(count: number, days: number, random: Random, now: number): Array<{ startedAt: number }> {
  const perDay = new Map<number, number>();
  const offsets: number[] = [];
  let guard = 0;

  while (offsets.length < count && guard < 20_000) {
    guard += 1;
    // More recent days are a little more likely: the habit builds up.
    const offset = 1 + Math.floor(random() ** 1.5 * days);
    const used = perDay.get(offset) ?? 0;

    if (used >= 3) {
      continue;
    }

    perDay.set(offset, used + 1);
    offsets.push(offset);
  }

  while (offsets.length < count) {
    offsets.push(1 + Math.floor(random() * days));
  }

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const timestamps = offsets.map((offset, index) => {
    const dayStart = startOfToday.getTime() - offset * 24 * 60 * MINUTE_MS;
    const hour = 8 + Math.floor(random() * 12);
    const minute = Math.floor(random() * 60);
    const position = (perDay.get(offset) ?? 1) > 1 ? index % 3 : 0;

    return dayStart + (hour + position) * 60 * MINUTE_MS + minute * MINUTE_MS;
  });

  return timestamps
    .sort((left, right) => left - right)
    .map((startedAt) => ({ startedAt }));
}

async function waitForFeedback(
  read: (sessionId: string) => Feedback | undefined,
  sessionId: string,
): Promise<Feedback> {
  const deadline = Date.now() + FEEDBACK_WAIT_MS;

  for (;;) {
    const feedback = read(sessionId);

    if (feedback) {
      return feedback;
    }

    if (Date.now() >= deadline) {
      throw new Error(`The evaluation of session ${sessionId} did not finish in time`);
    }

    await delay(FEEDBACK_POLL_MS);
  }
}

function printSummary(
  created: Array<{
    sessionId: string;
    startedAt: number;
    score: number | null;
    kind: SessionKind;
    bad: boolean;
    balance: number | null;
  }>,
  dashboard: Dashboard,
  caseMap: CaseMap,
  databasePath: string,
  options: CliOptions,
  range: { first: number; last: number } | null,
): void {
  const scores = dashboard.sessions.flatMap((entry) =>
    entry.overallScore === null ? [] : [entry.overallScore],
  );
  const balances = created.flatMap((entry) => (entry.balance === null ? [] : [entry.balance]));
  const voiceCount = created.filter((entry) => entry.kind === "voice").length;
  const badCount = created.filter((entry) => entry.bad).length;
  const played = new Set(
    caseMap.points.flatMap((point) => point.sessions.map((session) => session.sessionId)),
  );

  const parts = [
    `Database: ${path.relative(process.cwd(), databasePath) || databasePath}`,
    `Sessions: ${created.length} (${created.length - voiceCount} text, ${voiceCount} voice, ` +
      `${badCount} bad) (seed ${options.seed}, ${options.days} days, dashboard sees ${dashboard.sessionCount})`,
    range
      ? `Dates: ${formatDate(range.first)} to ${formatDate(range.last)}`
      : "Dates: none",
    `Scores: ${scores.length > 0 ? `${Math.min(...scores)} to ${Math.max(...scores)}` : "n/a"}`,
    `Conversation balance: ${balances.length} voice value(s), ${balances.join(", ") || "none"}`,
    `Radar: ${dashboard.radar
      .map((point) => `${point.key}=${point.average ?? "n/a"}`)
      .join(", ")}`,
    `Weakest: ${dashboard.weakestMetric ? `${dashboard.weakestMetric.key} (${dashboard.weakestMetric.average})` : "none"}`,
    `Missed categories: ${
      dashboard.mostMissedCategories.length > 0
        ? dashboard.mostMissedCategories
            .slice(0, 5)
            .map((category) => `${category.category} ${category.coverageRate}%`)
            .join(", ")
        : "none"
    }`,
    `Trend points: ${dashboard.trend.length}, time effectiveness across ${dashboard.timeEffectiveness.sessionCount} session(s)`,
    `Case map: ${caseMap.points.length} records (${caseMap.mode}), ${played.size} played`,
    `Focus areas: ${caseMap.focus.length} (mode ${caseMap.mode}, silhouette ${
      caseMap.silhouette === null ? "null" : caseMap.silhouette
    })`,
    ...caseMap.focus.map(
      (area) =>
        `  - share ${area.share} at (${area.x}, ${area.y}) r ${area.radius}: ` +
        area.patterns.join(", "),
    ),
    `Outcomes: ${summariseOutcomes(dashboard.sessions)}`,
  ];

  console.log("");
  for (const part of parts) {
    console.log(part);
  }
}

function summariseOutcomes(sessions: Array<{ outcome: string | null }>): string {
  const counts = new Map<string, number>();

  for (const session of sessions) {
    const key = session.outcome ?? "unscored";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts.entries()].map(([key, value]) => `${key} ${value}`).join(", ") || "none";
}

main().catch((error: unknown) => {
  console.error(`seed-dev-history failed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
