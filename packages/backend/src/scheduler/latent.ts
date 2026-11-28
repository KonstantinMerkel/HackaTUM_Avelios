import type { StudentProfile } from "@app/shared";
import { cosine, normalise, norm, weightedMean } from "../embedding/index.js";
import { patternKey, patternUrgency } from "./patterns.js";

/**
 * Latent case selection. Weak patterns become points in the record embedding
 * space; they are clustered so several unrelated weaknesses are not averaged
 * into one meaningless middle; one cluster is drawn per session; candidates
 * are ranked by maximal marginal relevance (close to the cluster, far from
 * recently played cases).
 */

/** Topic or category urgency from which a pattern counts as weak. */
export const WEAK_URGENCY = 0.35;
const MAX_WEAK_POINTS = 12;
const MAX_K = 4;
/**
 * Below this silhouette a split is not convincing, so all weak points stay
 * one cluster. 0.25 is the usual "no substantial structure" boundary.
 */
export const MIN_SILHOUETTE = 0.25;
/**
 * Within-cluster distance assumed for a cluster of one point, where the
 * silhouette is otherwise undefined. A lone weakness counts as its own region
 * when its nearest other cluster is clearly farther than this (centred cosine
 * distance 0.5, i.e. similarity below 0.5).
 */
const SINGLETON_DISTANCE = 0.5;
/** MMR trade-off between relevance and novelty. */
const LAMBDA = 0.7;
const LATENT_TEMPERATURE = 0.08;
/**
 * Share of draws that ignore the focus clusters and only seek novelty, so
 * strong areas still come back for maintenance and the map keeps being
 * explored. Overridable for the simulation via SCHEDULER_EXPLORATION_RATE.
 */
export const EXPLORATION_RATE = Number(process.env.SCHEDULER_EXPLORATION_RATE ?? 0.2);
const EXPLORATION_TEMPERATURE = 0.15;
const RECENT_RECORD_WEIGHTS = [1, 0.85, 0.7, 0.55, 0.4];
const RECENT_PERSONA_WEIGHTS = [1, 0.7, 0.4];
const PERSONA_REPEAT_PENALTY = 1.6;

export interface RecordFacts {
  id: string;
  topics: string[];
  checklist: { category: string }[];
}

export interface WeakPoint {
  /** Pattern key, e.g. "topic:acute chest pain". */
  key: string;
  vector: number[];
  weight: number;
  /** Records that define the point, with their share of it. */
  members: { recordId: string; share: number }[];
}

export interface WeakCluster {
  points: WeakPoint[];
  centroid: number[];
  weight: number;
}

export interface FocusModel {
  mode: "latent" | "exploration" | "unavailable";
  clusters: WeakCluster[];
  silhouette: number | null;
}

function distance(left: readonly number[], right: readonly number[]): number {
  return 1 - cosine(left, right);
}

/**
 * One point per weak topic or checklist category: the weighted mean of the
 * records carrying it. A category present in nearly every record (e.g.
 * allergies) has a centred mean close to zero; its weight shrinks with that
 * norm, so it stays a scalar signal instead of pulling towards the middle.
 */
export function buildWeakPoints(
  profile: StudentProfile,
  recordFacts: RecordFacts[],
  vectors: Map<string, number[]>,
): WeakPoint[] {
  const { patterns, sessionCount } = profile.schedulerState;
  const points: WeakPoint[] = [];

  for (const [key, state] of Object.entries(patterns)) {
    if (state.kind !== "topic" && state.kind !== "category") {
      continue;
    }

    const name = key.slice(key.indexOf(":") + 1);
    const urgency = patternUrgency(patterns, state.kind, name, sessionCount);

    if (urgency < WEAK_URGENCY) {
      continue;
    }

    const members: { recordId: string; share: number }[] = [];

    for (const record of recordFacts) {
      if (!vectors.has(record.id)) {
        continue;
      }

      if (state.kind === "topic") {
        if (record.topics.includes(name)) {
          members.push({ recordId: record.id, share: 1 });
        }
      } else if (record.checklist.length > 0) {
        const share =
          record.checklist.filter((item) => item.category === name).length / record.checklist.length;
        if (share > 0) {
          members.push({ recordId: record.id, share });
        }
      }
    }

    const mean = weightedMean(
      members.map((member) => vectors.get(member.recordId) ?? []),
      members.map((member) => member.share),
    );

    if (!mean) {
      continue;
    }

    const distinctness = norm(mean);
    const weight =
      state.kind === "topic" ? urgency * Math.sqrt(distinctness) : urgency * distinctness;

    if (weight > 0) {
      points.push({ key: patternKey(state.kind, name), vector: normalise(mean), weight, members });
    }
  }

  return points.sort((left, right) => right.weight - left.weight).slice(0, MAX_WEAK_POINTS);
}

function assign(points: WeakPoint[], medoids: number[]): number[] {
  return points.map((point) => {
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;

    medoids.forEach((medoid, cluster) => {
      const value = distance(point.vector, points[medoid]?.vector ?? []);
      if (value < bestDistance) {
        bestDistance = value;
        best = cluster;
      }
    });

    return best;
  });
}

/** Weighted k-medoids with deterministic farthest-first initialisation. */
export function kMedoids(points: WeakPoint[], k: number): number[] {
  const medoids = [0];

  while (medoids.length < k) {
    let best = -1;
    let bestScore = -1;

    points.forEach((point, index) => {
      if (medoids.includes(index)) {
        return;
      }
      const nearest = Math.min(...medoids.map((medoid) => distance(point.vector, points[medoid]?.vector ?? [])));
      const score = point.weight * nearest;
      if (score > bestScore) {
        bestScore = score;
        best = index;
      }
    });

    if (best === -1) {
      break;
    }
    medoids.push(best);
  }

  let labels = assign(points, medoids);

  for (let iteration = 0; iteration < 20; iteration += 1) {
    let changed = false;

    medoids.forEach((current, cluster) => {
      const members = points.flatMap((_, index) => (labels[index] === cluster ? [index] : []));
      let best = current;
      let bestCost = Number.POSITIVE_INFINITY;

      for (const candidate of members) {
        const cost = members.reduce(
          (sum, other) =>
            sum + (points[other]?.weight ?? 0) * distance(points[candidate]?.vector ?? [], points[other]?.vector ?? []),
          0,
        );
        if (cost < bestCost) {
          bestCost = cost;
          best = candidate;
        }
      }

      if (best !== current) {
        medoids[cluster] = best;
        changed = true;
      }
    });

    labels = assign(points, medoids);

    if (!changed) {
      break;
    }
  }

  return labels;
}

/** Weighted mean silhouette; a singleton uses SINGLETON_DISTANCE as its own spread. */
export function silhouette(points: WeakPoint[], labels: number[]): number {
  const clusters = new Set(labels);
  let total = 0;
  let weightSum = 0;

  points.forEach((point, index) => {
    const own = labels[index];
    const averageTo = (cluster: number): number => {
      let sum = 0;
      let weights = 0;
      points.forEach((other, otherIndex) => {
        if (otherIndex !== index && labels[otherIndex] === cluster) {
          sum += other.weight * distance(point.vector, other.vector);
          weights += other.weight;
        }
      });
      return weights === 0 ? Number.NaN : sum / weights;
    };

    const measured = averageTo(own ?? -1);
    const a = Number.isNaN(measured) ? SINGLETON_DISTANCE : measured;
    let value = 0;

    if (clusters.size > 1) {
      const b = Math.min(
        ...[...clusters].filter((cluster) => cluster !== own).map((cluster) => averageTo(cluster)),
      );
      const scale = Math.max(a, b);
      value = scale === 0 || !Number.isFinite(b) ? 0 : (b - a) / scale;
    }

    total += point.weight * value;
    weightSum += point.weight;
  });

  return weightSum === 0 ? 0 : total / weightSum;
}

function toClusters(points: WeakPoint[], labels: number[]): WeakCluster[] {
  const groups = new Map<number, WeakPoint[]>();

  points.forEach((point, index) => {
    const label = labels[index] ?? 0;
    groups.set(label, [...(groups.get(label) ?? []), point]);
  });

  return [...groups.values()]
    .map((members) => ({
      points: members,
      centroid: normalise(
        weightedMean(
          members.map((member) => member.vector),
          members.map((member) => member.weight),
        ) ?? [],
      ),
      weight: members.reduce((sum, member) => sum + member.weight, 0),
    }))
    .sort((left, right) => right.weight - left.weight);
}

/**
 * Clusters the weak points. k is not fixed: every k from 2 to 4 is tried and
 * the one with the best silhouette wins, unless no split clears
 * MIN_SILHOUETTE, in which case everything stays one cluster.
 */
export function clusterWeakPoints(points: WeakPoint[]): { clusters: WeakCluster[]; silhouette: number | null } {
  if (points.length === 0) {
    return { clusters: [], silhouette: null };
  }

  let bestLabels = points.map(() => 0);
  let bestScore: number | null = null;

  for (let k = 2; k <= Math.min(MAX_K, points.length); k += 1) {
    const labels = kMedoids(points, k);
    const score = silhouette(points, labels);

    if (score >= MIN_SILHOUETTE && (bestScore === null || score > bestScore)) {
      bestScore = score;
      bestLabels = labels;
    }
  }

  return { clusters: toClusters(points, bestLabels), silhouette: bestScore };
}

export function buildFocusModel(
  profile: StudentProfile,
  recordFacts: RecordFacts[],
  vectors: Map<string, number[]>,
): FocusModel {
  if (vectors.size === 0) {
    return { mode: "unavailable", clusters: [], silhouette: null };
  }

  const { clusters, silhouette: score } = clusterWeakPoints(buildWeakPoints(profile, recordFacts, vectors));
  return clusters.length === 0
    ? { mode: "exploration", clusters: [], silhouette: null }
    : { mode: "latent", clusters, silhouette: score };
}

function pickIndex(weights: number[], rng: () => number): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = rng() * total;

  for (let index = 0; index < weights.length; index += 1) {
    roll -= weights[index] ?? 0;
    if (roll <= 0) {
      return index;
    }
  }

  return weights.length - 1;
}

function recencyRedundancy(
  vector: number[],
  recent: string[],
  vectors: Map<string, number[]>,
  weights: number[],
): number {
  let redundancy = 0;

  recent.forEach((id, index) => {
    const other = vectors.get(id);
    if (other) {
      redundancy = Math.max(redundancy, (weights[index] ?? 0) * cosine(vector, other));
    }
  });

  return redundancy;
}

export interface RecordFactorResult {
  /** Multiplier per candidate record id, max 1. */
  factors: Map<string, number>;
  chosenCluster: number | null;
}

/**
 * Draws one focus cluster and turns each candidate's MMR score into a
 * multiplier for its scalar weight. Without weak clusters the draw explores:
 * it prefers cases far from what was played recently.
 */
export function latentRecordFactors(
  focus: FocusModel,
  candidateIds: string[],
  vectors: Map<string, number[]>,
  recentRecordIds: string[],
  rng: () => number,
): RecordFactorResult {
  const factors = new Map<string, number>();

  if (focus.mode === "unavailable") {
    candidateIds.forEach((id) => factors.set(id, 1));
    return { factors, chosenCluster: null };
  }

  const explore = focus.clusters.length === 0 || rng() < EXPLORATION_RATE;
  const chosenCluster = explore ? null : pickIndex(focus.clusters.map((cluster) => cluster.weight), rng);
  const centroid = chosenCluster === null ? undefined : focus.clusters[chosenCluster]?.centroid;
  const temperature = centroid ? LATENT_TEMPERATURE : EXPLORATION_TEMPERATURE;
  const scores = new Map<string, number>();

  for (const id of candidateIds) {
    const vector = vectors.get(id);
    if (!vector) {
      continue;
    }

    const redundancy = Math.max(0, recencyRedundancy(vector, recentRecordIds, vectors, RECENT_RECORD_WEIGHTS));
    scores.set(
      id,
      centroid ? LAMBDA * cosine(vector, centroid) - (1 - LAMBDA) * redundancy : -redundancy,
    );
  }

  const best = Math.max(...scores.values());
  const known: number[] = [];

  for (const [id, score] of scores) {
    const factor = Math.exp((score - best) / temperature);
    factors.set(id, factor);
    known.push(factor);
  }

  // Records without a vector yet get the average factor instead of zero.
  const fallback = known.length === 0 ? 1 : known.reduce((sum, value) => sum + value, 0) / known.length;
  for (const id of candidateIds) {
    if (!factors.has(id)) {
      factors.set(id, fallback);
    }
  }

  return { factors, chosenCluster };
}

/** Penalises personas close to the ones played most recently, e.g. the same persona twice in a row. */
export function personaNoveltyFactor(
  personaId: string,
  vectors: Map<string, number[]>,
  recentPersonaIds: string[],
): number {
  const vector = vectors.get(personaId);

  if (!vector) {
    const index = recentPersonaIds.indexOf(personaId);
    return index === -1 ? 1 : Math.exp(-PERSONA_REPEAT_PENALTY * (RECENT_PERSONA_WEIGHTS[index] ?? 0));
  }

  const redundancy = Math.max(0, recencyRedundancy(vector, recentPersonaIds, vectors, RECENT_PERSONA_WEIGHTS));
  return Math.exp(-PERSONA_REPEAT_PENALTY * redundancy);
}

export const RECENT_RECORD_COUNT = RECENT_RECORD_WEIGHTS.length;
export const RECENT_PERSONA_COUNT = RECENT_PERSONA_WEIGHTS.length;
