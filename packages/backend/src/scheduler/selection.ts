import type { Complexity, Persona, StudentProfile } from "@app/shared";
import { desc } from "drizzle-orm";
import { db } from "../db/client.js";
import { personas, records, sessions } from "../db/schema.js";
import { loadVectors } from "../embedding/index.js";
import { ensureTestPersona, isTestMode } from "../import/index.js";
import { SessionError } from "../session/errors.js";
import { FALLBACK_PATTERN_URGENCY, patternUrgency } from "./patterns.js";
import {
  RECENT_PERSONA_COUNT,
  RECENT_RECORD_COUNT,
  buildFocusModel,
  latentRecordFactors,
  personaNoveltyFactor,
} from "./latent.js";
import type { SelectedPair, SelectionTrace } from "./types.js";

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

/** New students start varied, but favour shorter and easier cases. */
const START_COMPLEXITY_BIAS: Record<Complexity, number> = {
  low: 1.6,
  medium: 1,
  high: 0.55,
};

/**
 * Records from the last few sessions are strongly discouraged in every mode:
 * the pair is new, but the student would already know the diagnosis.
 */
const RECENT_REPEAT_SESSIONS = 3;
const RECENT_REPEAT_FACTOR = 0.02;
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

/** Record and persona ids of the most recent sessions, newest first. */
function listRecentSessions(limit: number): { recordId: string; personaId: string }[] {
  return db
    .select({ recordId: sessions.recordId, personaId: sessions.personaId })
    .from(sessions)
    .orderBy(desc(sessions.startedAt))
    .limit(limit)
    .all();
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
 * categories it covers and how much it exercises goal-directed structure.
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
  const traitScore = 0.6 * goalUrgency;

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

function noPairError(scoped: boolean): SessionError {
  return new SessionError(
    scoped
      ? "No unused record and persona pair is left in this patient set. Widen the set or pick another one."
      : "No unused record and persona pair is available. Import more records or personas to continue.",
    "no_pair",
    409,
  );
}

/**
 * Picks the next case. Each candidate record keeps its scalar weight from the
 * patterns it trains (topics, checklist categories, complexity) and is
 * multiplied by a latent factor: weak patterns are clustered in the record
 * embedding space, one cluster is drawn, and records close to it but unlike
 * the recently played ones are preferred (MMR). The persona is drawn from the
 * unused personas for that record, weighted by the skills it trains and by how
 * different it is from recent personas. Pairs already played are never
 * repeated, and the weighted draw keeps the selection varied. Without stored
 * embeddings the latent factor is 1, which is the plain scalar draw.
 *
 * `allowedRecordIds` restricts the candidate records, which is how a patient
 * set scopes the draw. Scoping only narrows the pool: weighting, clustering and
 * the no-repeat rule work the same way inside it.
 */
export function selectPair(
  profile: StudentProfile,
  rng: () => number = Math.random,
  allowedRecordIds?: ReadonlySet<string>,
): SelectedPair {
  const scoped = allowedRecordIds !== undefined;
  const allRecordRows = db
    .select({
      id: records.id,
      topics: records.topics,
      complexity: records.complexity,
      checklist: records.checklist,
    })
    .from(records)
    .all();
  const recordRows = scoped
    ? allRecordRows.filter((record) => allowedRecordIds.has(record.id))
    : allRecordRows;
  // TEST=1 offers exactly one persona, whatever else is in the library. Ensure
  // it exists before reading, so the first draw sees it.
  const testPersonaId = isTestMode() ? ensureTestPersona() : undefined;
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
  const candidatePersonas =
    testPersonaId === undefined
      ? personaRows
      : personaRows.filter((persona) => persona.id === testPersonaId);

  if (recordRows.length === 0 || candidatePersonas.length === 0) {
    throw noPairError(scoped);
  }

  const used = listUsedPairKeys();
  const groups: RecordGroup[] = [];

  for (const record of recordRows) {
    const available = candidatePersonas.filter(
      (persona) => !used.has(pairKey(record.id, persona.id)),
    );

    if (available.length > 0) {
      groups.push({ record, personas: available });
    }
  }

  // TEST=1 never runs out: once every record was played, played pairs are drawn
  // again and the session module replaces the earlier session.
  if (groups.length === 0 && testPersonaId !== undefined) {
    for (const record of recordRows) {
      groups.push({ record, personas: candidatePersonas });
    }
  }

  if (groups.length === 0) {
    throw noPairError(scoped);
  }

  const recordVectors = loadVectors("record").vectors;
  const personaVectors = loadVectors("persona").vectors;
  const recent = listRecentSessions(
    Math.max(RECENT_RECORD_COUNT, RECENT_PERSONA_COUNT, RECENT_REPEAT_SESSIONS),
  );
  const focus = buildFocusModel(profile, recordRows, recordVectors);
  const { factors, chosenCluster } = latentRecordFactors(
    focus,
    groups.map((group) => group.record.id),
    recordVectors,
    recent.slice(0, RECENT_RECORD_COUNT).map((row) => row.recordId),
    rng,
  );

  const justPlayed = new Set(recent.slice(0, RECENT_REPEAT_SESSIONS).map((row) => row.recordId));
  const weights = groups.map(
    (group) =>
      Math.max(0.0001, recordWeight(profile, group.record, rng)) *
      (factors.get(group.record.id) ?? 1) *
      (justPlayed.has(group.record.id) ? RECENT_REPEAT_FACTOR : 1),
  );
  const group = pickWeighted(groups, (candidate) => weights[groups.indexOf(candidate)] ?? 0, rng);
  const recentPersonaIds = recent.slice(0, RECENT_PERSONA_COUNT).map((row) => row.personaId);
  const persona = pickWeighted(
    group.personas,
    (candidate) =>
      personaWeight(profile, candidate, rng) *
      personaNoveltyFactor(candidate.id, personaVectors, recentPersonaIds),
    rng,
  );

  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const clusterTotal = focus.clusters.reduce((sum, cluster) => sum + cluster.weight, 0);
  const trace: SelectionTrace = {
    mode: focus.mode,
    clusters: focus.clusters.map((cluster) => ({
      patterns: cluster.points.map((point) => point.key),
      share: clusterTotal === 0 ? 0 : Math.round((cluster.weight / clusterTotal) * 1000) / 1000,
    })),
    silhouette: focus.silhouette === null ? null : Math.round(focus.silhouette * 1000) / 1000,
    chosenCluster,
    topRecords: groups
      .map((candidate, index) => ({
        recordId: candidate.record.id,
        probability: total === 0 ? 0 : Math.round(((weights[index] ?? 0) / total) * 1000) / 1000,
      }))
      .sort((left, right) => right.probability - left.probability)
      .slice(0, 5),
  };

  return { recordId: group.record.id, personaId: persona.id, trace };
}

/** Number of record/persona combinations the student has not played yet. */
export function countRemainingPairs(): number {
  const recordCount = db.select({ id: records.id }).from(records).all().length;
  const personaCount = db.select({ id: personas.id }).from(personas).all().length;

  return Math.max(0, recordCount * personaCount - listUsedPairKeys().size);
}
