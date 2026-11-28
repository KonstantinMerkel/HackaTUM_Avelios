import {
  FeedbackSchema,
  sessionScoreOf,
  type CaseMap,
  type CaseMapFocus,
  type CaseMapGroupLabel,
  type CaseMapPoint,
  type SessionScore,
} from "@app/shared";
import { desc } from "drizzle-orm";
import { db } from "../db/client.js";
import { feedback, records, sessions } from "../db/schema.js";
import { cosine, loadMapCoordinates, loadVectors } from "../embedding/index.js";
import { buildFocusModel } from "./latent.js";
import { getStudentProfile } from "./state.js";

/** Display groups for map labels; the first matching topic wins. */
const GROUPS: { label: string; topics: string[] }[] = [
  { label: "Heart and lungs", topics: ["cardiology", "pulmonology", "vascular emergency"] },
  { label: "Abdomen and kidneys", topics: ["gastroenterology", "hepatology", "urology", "nephrology"] },
  { label: "Brain and mind", topics: ["neurology", "psychiatry"] },
  { label: "Hormones, blood and cancer", topics: ["endocrinology", "haematology", "oncology"] },
  { label: "Women and children", topics: ["gynecology", "obstetrics", "paediatrics"] },
  { label: "Infection, skin and senses", topics: ["infectious disease", "dermatology", "ENT", "ophthalmology"] },
  { label: "Joints and bones", topics: ["musculoskeletal", "rheumatology"] },
];
const OTHER_GROUP = "Other";
/** Records nearest to a focus centroid that define its place on the map. */
const FOCUS_NEIGHBOURS = 6;

export function displayGroup(topics: string[]): string {
  for (const topic of topics) {
    const group = GROUPS.find((candidate) => candidate.topics.includes(topic));
    if (group) {
      return group.label;
    }
  }
  return OTHER_GROUP;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * The record embedding space as a 2D map: every record with its played
 * sessions, the weak clusters the scheduler currently draws from, and a label
 * per display group. Exposes topics only, never diagnoses or checklists.
 */
export function getCaseMap(): CaseMap {
  const { model, points: coordinates } = loadMapCoordinates();
  const recordRows = db
    .select({ id: records.id, topics: records.topics, complexity: records.complexity, checklist: records.checklist })
    .from(records)
    .all();
  const sessionRows = db
    .select({ id: sessions.id, recordId: sessions.recordId, startedAt: sessions.startedAt, status: sessions.status })
    .from(sessions)
    .orderBy(desc(sessions.startedAt))
    .all();

  const outcomes = new Map<string, SessionScore>();
  for (const row of db.select({ sessionId: feedback.sessionId, payload: feedback.payload }).from(feedback).all()) {
    const parsed = FeedbackSchema.safeParse(row.payload);
    if (parsed.success) {
      outcomes.set(row.sessionId, sessionScoreOf(parsed.data));
    }
  }

  if (coordinates.size === 0) {
    return { model: null, points: [], focus: [], groups: [], mode: "unavailable", silhouette: null };
  }

  const points: CaseMapPoint[] = recordRows.flatMap((record) => {
    const xy = coordinates.get(record.id);
    if (!xy) {
      return [];
    }
    return [
      {
        recordId: record.id,
        x: xy[0],
        y: xy[1],
        group: displayGroup(record.topics),
        topics: record.topics,
        complexity: record.complexity,
        sessions: sessionRows
          .filter((row) => row.recordId === record.id)
          .map((row) => ({
            sessionId: row.id,
            startedAt: row.startedAt,
            status: row.status,
            outcome: outcomes.get(row.id)?.outcome ?? null,
            decisionLevel: outcomes.get(row.id)?.decisionLevel ?? null,
          })),
      },
    ];
  });

  // Labels sit on each group's medoid: the member closest to all others. A
  // plain mean lands in empty space when a group is spread over the map.
  const byGroup = new Map<string, CaseMapPoint[]>();
  for (const point of points) {
    byGroup.set(point.group, [...(byGroup.get(point.group) ?? []), point]);
  }
  const groups: CaseMapGroupLabel[] = [...byGroup]
    .filter(([group]) => group !== OTHER_GROUP)
    .map(([group, members]) => {
      const medoid = members.reduce((best, candidate) => {
        const cost = (point: CaseMapPoint) =>
          members.reduce((sum, other) => sum + Math.hypot(point.x - other.x, point.y - other.y), 0);
        return cost(candidate) < cost(best) ? candidate : best;
      });
      return { group, x: medoid.x, y: medoid.y, count: members.length };
    });

  const { vectors } = loadVectors("record");
  const focusModel = buildFocusModel(getStudentProfile(), recordRows, vectors);
  const totalWeight = focusModel.clusters.reduce((sum, cluster) => sum + cluster.weight, 0);
  const focus: CaseMapFocus[] = focusModel.clusters.map((cluster) => {
    const nearest = [...vectors]
      .filter(([id]) => coordinates.has(id))
      .map(([id, vector]) => ({ id, similarity: cosine(vector, cluster.centroid) }))
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, FOCUS_NEIGHBOURS);
    // Anchor on the single closest record; averaging neighbours that are
    // spread over the map would place the region in empty space.
    const xy: [number, number][] = nearest.map((item) => coordinates.get(item.id) ?? [0, 0]);
    const [x, y] = xy[0] ?? [0, 0];
    const distances = xy.map(([px, py]) => Math.hypot(px - x, py - y)).sort((left, right) => left - right);
    const radius = Math.min(0.25, distances[Math.floor(distances.length / 2)] ?? 0);

    return {
      x: round(x),
      y: round(y),
      radius: round(Math.max(0.08, radius)),
      share: totalWeight === 0 ? 0 : round(cluster.weight / totalWeight),
      patterns: cluster.points.map((point) => point.key),
    };
  });

  return {
    model,
    points,
    focus,
    groups,
    mode: focusModel.mode,
    silhouette: focusModel.silhouette === null ? null : round(focusModel.silhouette),
  };
}
