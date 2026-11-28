import {
  SchedulerStateSchema,
  createDefaultSchedulerState,
  type Feedback,
  type PatternKind,
  type StudentProfile,
} from "@app/shared";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { records, sessions, studentProfile } from "../db/schema.js";
import { reviewPatterns } from "./patterns.js";

const LOCAL_PROFILE_ID = "local";

const DIAGNOSIS_SCORES = {
  correct: 100,
  partial: 55,
  incorrect: 10,
} as const;

/**
 * Merges a persisted state with the current defaults, so old rows still load.
 * The time-management skill was removed; legacy keys are dropped on read.
 */
function normaliseState(value: unknown): StudentProfile["schedulerState"] {
  const state = SchedulerStateSchema.parse({
    ...createDefaultSchedulerState(),
    ...(typeof value === "object" && value !== null ? value : {}),
  });

  delete state.patterns["skill:timeManagement"];
  delete state.metricAverages.timeManagement;

  return state;
}

/**
 * Reads the single local student profile, creating it with the default
 * scheduler state on first use. The profile row id is "local".
 */
export function getStudentProfile(): StudentProfile {
  const existing = db
    .select()
    .from(studentProfile)
    .where(eq(studentProfile.id, LOCAL_PROFILE_ID))
    .get();

  if (existing) {
    return {
      id: existing.id,
      schedulerState: normaliseState(existing.schedulerState),
      createdAt: existing.createdAt,
      updatedAt: existing.updatedAt,
    };
  }

  db.insert(studentProfile)
    .values({
      id: LOCAL_PROFILE_ID,
      schedulerState: createDefaultSchedulerState(),
      updatedAt: Date.now(),
    })
    .onConflictDoNothing()
    .run();

  const created = db
    .select()
    .from(studentProfile)
    .where(eq(studentProfile.id, LOCAL_PROFILE_ID))
    .get();

  if (!created) {
    throw new Error("Failed to create the local student profile");
  }

  return {
    id: created.id,
    schedulerState: normaliseState(created.schedulerState),
    createdAt: created.createdAt,
    updatedAt: created.updatedAt,
  };
}

function average(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

interface CategoryCoverage {
  category: string;
  score: number;
  missed: number;
}

function categoryCoverage(feedback: Feedback): CategoryCoverage[] {
  const groups = new Map<string, { covered: number; total: number }>();

  for (const item of feedback.checklist) {
    const group = groups.get(item.category) ?? { covered: 0, total: 0 };
    group.total += 1;

    if (item.covered) {
      group.covered += 1;
    }

    groups.set(item.category, group);
  }

  return Array.from(groups, ([category, group]) => ({
    category,
    score: Math.round((group.covered / group.total) * 100),
    missed: group.total - group.covered,
  }));
}

function overallCoverage(feedback: Feedback, metricAverage: number | null): number {
  if (feedback.checklist.length === 0) {
    return metricAverage === null ? 50 : Math.round(metricAverage);
  }

  const covered = feedback.checklist.filter((item) => item.covered).length;
  return Math.round((covered / feedback.checklist.length) * 100);
}

function topicScore(feedback: Feedback, coverage: number): number {
  if (!feedback.diagnosis) {
    return coverage;
  }

  const diagnosis = DIAGNOSIS_SCORES[feedback.diagnosis.match];
  return Math.round(0.65 * coverage + 0.35 * diagnosis);
}

function patternReviews(
  feedback: Feedback,
  topics: string[],
  coverage: number,
): { kind: PatternKind; name: string; score: number }[] {
  const reviews: { kind: PatternKind; name: string; score: number }[] = [];

  for (const metric of feedback.metrics) {
    if (metric.score !== null) {
      reviews.push({ kind: "skill", name: metric.key, score: metric.score });
    }
  }

  for (const category of categoryCoverage(feedback)) {
    reviews.push({ kind: "category", name: category.category, score: category.score });
  }

  const score = topicScore(feedback, coverage);

  for (const topic of new Set(topics)) {
    reviews.push({ kind: "topic", name: topic, score });
  }

  return reviews;
}

function nextMetricAverages(
  previous: Record<string, number>,
  feedback: Feedback,
): Record<string, number> {
  const next = { ...previous };

  for (const metric of feedback.metrics) {
    if (metric.score === null) {
      continue;
    }

    const before = next[metric.key];
    next[metric.key] =
      before === undefined
        ? metric.score
        : Math.round((before * 0.7 + metric.score * 0.3) * 10) / 10;
  }

  return next;
}

function nextMissedCategories(
  previous: Record<string, number>,
  coverage: CategoryCoverage[],
): Record<string, number> {
  const next = { ...previous };

  for (const category of coverage) {
    if (category.missed > 0) {
      next[category.category] = (next[category.category] ?? 0) + category.missed;
    }
  }

  return next;
}

/**
 * Folds a finished session's feedback into the scheduler state. Skills come
 * from metric scores, categories from checklist coverage, and topics from the
 * record's underlying patterns using fulfillment and diagnosis match. Updates
 * are idempotent per session id.
 */
export function updateProfileAfterFeedback(feedback: Feedback): StudentProfile {
  const profile = getStudentProfile();
  const state = profile.schedulerState;

  if (state.processedSessionIds.includes(feedback.sessionId)) {
    return profile;
  }

  const session = db
    .select({ recordId: sessions.recordId, personaId: sessions.personaId })
    .from(sessions)
    .where(eq(sessions.id, feedback.sessionId))
    .get();

  if (!session) {
    throw new Error(`Cannot update the scheduler for unknown session ${feedback.sessionId}`);
  }

  const record = db
    .select({ topics: records.topics })
    .from(records)
    .where(eq(records.id, session.recordId))
    .get();

  if (!record) {
    throw new Error(`Cannot update the scheduler: record ${session.recordId} is missing`);
  }

  const scoredMetrics = feedback.metrics.flatMap((metric) =>
    metric.score === null ? [] : [metric.score],
  );
  const metricAverage = average(scoredMetrics);
  const coverage = overallCoverage(feedback, metricAverage);
  const sessionCount = state.sessionCount + 1;
  const categories = categoryCoverage(feedback);
  const pairExists = state.seenPairs.some(
    (pair) => pair.recordId === session.recordId && pair.personaId === session.personaId,
  );

  const nextState = {
    ...state,
    sessionCount,
    patterns: reviewPatterns(
      state.patterns,
      patternReviews(feedback, record.topics, coverage),
      sessionCount,
    ),
    processedSessionIds: [...state.processedSessionIds, feedback.sessionId],
    seenPairs: pairExists
      ? state.seenPairs
      : [...state.seenPairs, { recordId: session.recordId, personaId: session.personaId }],
    topicExposure: record.topics.reduce<Record<string, number>>(
      (exposure, topic) => ({
        ...exposure,
        [topic]: (exposure[topic] ?? 0) + 1,
      }),
      { ...state.topicExposure },
    ),
    missedCategoryCounts: nextMissedCategories(state.missedCategoryCounts, categories),
    metricAverages: nextMetricAverages(state.metricAverages, feedback),
    lastFeedbackAt: Date.now(),
  };

  const updatedAt = Date.now();

  db.update(studentProfile)
    .set({ schedulerState: nextState, updatedAt })
    .where(eq(studentProfile.id, LOCAL_PROFILE_ID))
    .run();

  return { ...profile, schedulerState: nextState, updatedAt };
}
