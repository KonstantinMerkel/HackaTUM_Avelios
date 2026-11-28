import type { Complexity, Persona, StudentProfile } from "@app/shared";
import { db } from "../db/client.js";
import { personas, records, sessions } from "../db/schema.js";
import { SessionError } from "../session/errors.js";
import { FALLBACK_PATTERN_URGENCY, patternUrgency } from "./patterns.js";
import type { SelectedPair } from "./types.js";

interface RecordCandidate {
  id: string;
  topics: string[];
  complexity: Complexity;
  checklist: { category: string }[];
}

interface RecordGroup {
  record: RecordCandidate;
  personas: Persona[];
}

const COMPLEXITY_WEIGHT: Record<Complexity, number> = {
  low: 0.4,
  medium: 0.8,
  high: 1.2,
};

/** New students start varied, but favour shorter and easier cases. */
const START_COMPLEXITY_BIAS: Record<Complexity, number> = {
  low: 1.6,
  medium: 1,
  high: 0.55,
};

const CHECKLIST_DEPTH_REFERENCE = 8;

function pairKey(recordId: string, personaId: string): string {
  return `${recordId}::${personaId}`;
}

function listUsedPairKeys(): Set<string> {
  const used = new Set<string>();

  const rows = db
    .select({ recordId: sessions.recordId, personaId: sessions.personaId })
    .from(sessions)
    .all();

  for (const row of rows) {
    used.add(pairKey(row.recordId, row.personaId));
  }

  return used;
}

function skillUrgency(profile: StudentProfile, key: string): number {
  return patternUrgency(
    profile.schedulerState.patterns,
    "skill",
    key,
    profile.schedulerState.sessionCount,
  );
}

function averageUrgency(profile: StudentProfile, kind: "category" | "topic", names: string[]): number {
  if (names.length === 0) {
    return FALLBACK_PATTERN_URGENCY;
  }

  const total = names.reduce(
    (sum, name) =>
      sum +
      patternUrgency(
        profile.schedulerState.patterns,
        kind,
        name,
        profile.schedulerState.sessionCount,
      ),
    0,
  );

  return total / names.length;
}

/**
 * Record weight from the patterns it trains: its topics, the checklist
 * categories it covers, and how much it exercises structure and time
 * management through complexity and checklist depth.
 */
function recordWeight(profile: StudentProfile, record: RecordCandidate, rng: () => number): number {
  const { sessionCount, patterns } = profile.schedulerState;
  const isStart = sessionCount === 0 || Object.keys(patterns).length === 0;

  if (isStart) {
    return START_COMPLEXITY_BIAS[record.complexity] * (0.7 + 0.6 * rng());
  }

  const categories = [...new Set(record.checklist.map((item) => item.category))];
  const topicUrgency = averageUrgency(profile, "topic", record.topics);
  const categoryUrgency = averageUrgency(profile, "category", categories);
  const goalUrgency = skillUrgency(profile, "goalDirectedness");
  const timeUrgency = skillUrgency(profile, "timeManagement");
  const depth = Math.min(1.5, record.checklist.length / CHECKLIST_DEPTH_REFERENCE);
  const traitScore =
    0.6 * goalUrgency * COMPLEXITY_WEIGHT[record.complexity] +
    0.5 * timeUrgency * Math.max(0.4, depth);

  const weight = 0.4 + 2.4 * topicUrgency + 2 * categoryUrgency + traitScore;
  return weight * (0.85 + 0.3 * rng());
}

/**
 * Persona weight for the chosen record. Weak empathy prefers expressive
 * personas with concerns, weak lay comprehensibility prefers low health
 * literacy, since those are the traits that make the skill harder.
 */
function personaWeight(profile: StudentProfile, persona: Persona, rng: () => number): number {
  const empathyUrgency = skillUrgency(profile, "empathy");
  const layUrgency = skillUrgency(profile, "layComprehensibility");
  const concernFactor = persona.concerns.length > 0 ? 1 : 0.35;
  const emotionFactor = persona.baselineEmotion.trim().toLowerCase() === "calm" ? 0.5 : 1;
  const literacyFactor =
    persona.healthLiteracy === "low" ? 1 : persona.healthLiteracy === "medium" ? 0.6 : 0.3;

  return (
    0.5 +
    1.8 * empathyUrgency * concernFactor * emotionFactor +
    1.8 * layUrgency * literacyFactor +
    0.3 * rng()
  );
}

function pickWeighted<T>(items: T[], weightOf: (item: T) => number, rng: () => number): T {
  const weights = items.map((item) => Math.max(0.0001, weightOf(item)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = rng() * total;

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const weight = weights[index];

    if (item === undefined || weight === undefined) {
      continue;
    }

    roll -= weight;

    if (roll <= 0) {
      return item;
    }
  }

  const last = items[items.length - 1];

  if (last === undefined) {
    throw new Error("Cannot pick from an empty list");
  }

  return last;
}

function noPairError(): SessionError {
  return new SessionError(
    "No unused record and persona pair is available. Import more records or personas to continue.",
    "no_pair",
    409,
  );
}

/**
 * Picks the next case. Candidate records are scored by how strongly they cover
 * due and weak topics and checklist categories, then combined with the unused
 * persona that best trains the student's weak skills. Pairs already played are
 * never repeated, and a weighted draw keeps the selection varied.
 */
export function selectPair(
  profile: StudentProfile,
  rng: () => number = Math.random,
): SelectedPair {
  const recordRows = db
    .select({
      id: records.id,
      topics: records.topics,
      complexity: records.complexity,
      checklist: records.checklist,
    })
    .from(records)
    .all();
  const personaRows = db
    .select({
      id: personas.id,
      personalityTraits: personas.personalityTraits,
      baselineEmotion: personas.baselineEmotion,
      talkativeness: personas.talkativeness,
      healthLiteracy: personas.healthLiteracy,
      speechStyle: personas.speechStyle,
      concerns: personas.concerns,
    })
    .from(personas)
    .all();

  if (recordRows.length === 0 || personaRows.length === 0) {
    throw noPairError();
  }

  const used = listUsedPairKeys();
  const groups: RecordGroup[] = [];

  for (const record of recordRows) {
    const available = personaRows.filter(
      (persona) => !used.has(pairKey(record.id, persona.id)),
    );

    if (available.length > 0) {
      groups.push({ record, personas: available });
    }
  }

  if (groups.length === 0) {
    throw noPairError();
  }

  const group = pickWeighted(
    groups,
    (candidate) => recordWeight(profile, candidate.record, rng),
    rng,
  );
  const persona = pickWeighted(
    group.personas,
    (candidate) => personaWeight(profile, candidate, rng),
    rng,
  );

  return { recordId: group.record.id, personaId: persona.id };
}

/** Number of record/persona combinations the student has not played yet. */
export function countRemainingPairs(): number {
  const recordCount = db.select({ id: records.id }).from(records).all().length;
  const personaCount = db.select({ id: personas.id }).from(personas).all().length;

  return Math.max(0, recordCount * personaCount - listUsedPairKeys().size);
}
