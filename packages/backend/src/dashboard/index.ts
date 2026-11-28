import {
  DASHBOARD_WINDOW_SESSIONS,
  FeedbackSchema,
  computeSessionScore,
  METRIC_KEYS,
  type ChecklistResult,
  type Dashboard,
  type DashboardMissedCategory,
  type DashboardRadarPoint,
  type DashboardSessionPoint,
  type DashboardSessionSummary,
  type DashboardTimeEffectiveness,
  type DashboardWeakestMetric,
  type Feedback,
  type MetricKey,
  type SessionScore,
  type MetricScore,
} from "@app/shared";
import { desc, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { feedback, records, sessions } from "../db/schema.js";

/** Sessions that were scored, newest first. */
interface EvaluatedSession {
  id: string;
  startedAt: number;
  mode: "text" | "voice";
  feedback: Feedback;
}

function round(value: number): number {
  return Math.round(value);
}

function average(values: number[]): MetricScore {
  if (values.length === 0) {
    return null;
  }

  return round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function scoresForSession(session: {
  mode: "text" | "voice";
  feedback: Feedback;
}): Record<MetricKey, MetricScore> {
  const scores = Object.fromEntries(METRIC_KEYS.map((key) => [key, null])) as Record<
    MetricKey,
    MetricScore
  >;

  for (const metric of session.feedback.metrics) {
    scores[metric.key] = metric.score;
  }

  // Conversation balance is only meaningful with utterance timings from voice.
  if (session.mode !== "voice") {
    scores.conversationBalance = null;
  }

  return scores;
}


/**
 * Stored session score, or for feedback saved before scores existed, the same
 * formula over the mode-aware metrics (balance does not count in text mode).
 */
function sessionScore(session: { mode: "text" | "voice"; feedback: Feedback }): SessionScore {
  if (session.feedback.score) {
    return session.feedback.score;
  }

  const scores = scoresForSession(session);
  return computeSessionScore({
    ...session.feedback,
    metrics: METRIC_KEYS.map((key) => ({ score: scores[key] })),
  });
}

function summaryScore(score: SessionScore | null) {
  return { overallScore: score?.total ?? null, outcome: score?.outcome ?? null, score };
}

/**
 * The final cumulative fulfillment point. Falls back to checklist coverage when
 * no fulfillment series was recorded.
 */
function finalFulfillment(result: Feedback): MetricScore {
  const lastPoint = result.fulfillment[result.fulfillment.length - 1];

  if (lastPoint) {
    return round(lastPoint.percent);
  }

  if (result.checklist.length === 0) {
    return 0;
  }

  const covered = result.checklist.filter((item) => item.covered).length;
  return round((covered / result.checklist.length) * 100);
}

/**
 * A category counts as asked about in a session when at least one of its
 * checklist findings was covered. The rate is the share of sessions in which
 * the category appeared and was asked about.
 */
function missedCategories(evaluated: EvaluatedSession[]): DashboardMissedCategory[] {
  const tallies = new Map<string, { sessions: number; asked: number }>();

  for (const session of evaluated) {
    const byCategory = new Map<string, ChecklistResult[]>();

    for (const item of session.feedback.checklist) {
      const items = byCategory.get(item.category) ?? [];
      items.push(item);
      byCategory.set(item.category, items);
    }

    for (const [category, items] of byCategory) {
      const tally = tallies.get(category) ?? { sessions: 0, asked: 0 };
      tally.sessions += 1;
      tally.asked += items.some((item) => item.covered) ? 1 : 0;
      tallies.set(category, tally);
    }
  }

  return Array.from(tallies, ([category, tally]) => ({
    category,
    coverageRate: round((tally.asked / tally.sessions) * 100),
  }))
    .filter((category) => category.coverageRate < 100)
    .sort(
      (left, right) =>
        left.coverageRate - right.coverageRate || left.category.localeCompare(right.category),
    );
}

/** Global time effectiveness over every evaluated session, not only the window. */
function timeEffectivenessSummary(evaluated: EvaluatedSession[]): DashboardTimeEffectiveness {
  const scores: number[] = [];
  const verdictCounts = {
    within_expected: 0,
    over_expected: 0,
    time_limit: 0,
  };

  for (const session of evaluated) {
    const metric = session.feedback.metrics.find((entry) => entry.key === "timeEffectiveness");

    if (!metric || metric.key !== "timeEffectiveness" || metric.score === null) {
      continue;
    }

    scores.push(metric.score);
    verdictCounts[metric.details.verdict] += 1;
  }

  const sessionCount = scores.length;

  return {
    averageScore: average(scores),
    withinExpectedPercent:
      sessionCount === 0
        ? null
        : round((verdictCounts.within_expected / sessionCount) * 100),
    sessionCount,
    verdictCounts,
  };
}

function weakestMetric(
  radar: DashboardRadarPoint[],
  window: EvaluatedSession[],
): DashboardWeakestMetric | null {
  const scored = radar.filter(
    (point): point is { key: MetricKey; average: number } => point.average !== null,
  );
  const weakest = scored.reduce<{ key: MetricKey; average: number } | null>(
    (current, point) => (current === null || point.average < current.average ? point : current),
    null,
  );

  if (weakest === null) {
    return null;
  }

  const markers = window
    .filter((session) => scoresForSession(session)[weakest.key] !== null)
    .flatMap((session) =>
      session.feedback.markers
        .filter((marker) => marker.metric === weakest.key && marker.kind === "negative")
        .map((marker) => ({
          sessionId: session.id,
          utteranceId: marker.utteranceId,
          kind: marker.kind,
          note: marker.note,
          uncertain: marker.uncertain ? true : undefined,
        })),
    );

  return { key: weakest.key, average: weakest.average, markers };
}

/** Aggregates the last N sessions for the long-term dashboard. */
export function buildDashboard(): Dashboard {
  const rows = db
    .select({
      id: sessions.id,
      startedAt: sessions.startedAt,
      mode: sessions.mode,
      chiefComplaint: records.chiefComplaint,
      briefing: records.briefing,
      result: feedback.payload,
    })
    .from(sessions)
    .innerJoin(records, eq(sessions.recordId, records.id))
    .leftJoin(feedback, eq(sessions.id, feedback.sessionId))
    .where(eq(sessions.status, "ended"))
    .orderBy(desc(sessions.startedAt), desc(sessions.id))
    .all();

  const evaluated: EvaluatedSession[] = rows.flatMap((row) =>
    row.result === null
      ? []
      : [
          {
            id: row.id,
            startedAt: row.startedAt,
            mode: row.mode,
            // Old feedback rows still carry removed metrics and fields.
            feedback: FeedbackSchema.parse(row.result),
          },
        ],
  );
  const window = evaluated.slice(0, DASHBOARD_WINDOW_SESSIONS);

  const timeEffectiveness = timeEffectivenessSummary(evaluated);
  const radar: DashboardRadarPoint[] = METRIC_KEYS.map((key) => ({
    key,
    // Time effectiveness is global so the radar does not misrepresent it as
    // a recent-window skill; the other axes stay windowed.
    average:
      key === "timeEffectiveness"
        ? timeEffectiveness.averageScore
        : average(
            window
              .map((session) => scoresForSession(session)[key])
              .filter((score): score is number => score !== null),
          ),
  }));

  const trend: DashboardSessionPoint[] = [...window].reverse().map((session) => ({
    sessionId: session.id,
    startedAt: session.startedAt,
    scores: scoresForSession(session),
    fulfillmentPercent: finalFulfillment(session.feedback),
  }));

  const summaries: DashboardSessionSummary[] = rows.map((row) => ({
    sessionId: row.id,
    startedAt: row.startedAt,
    diagnosisHiddenTitle: row.chiefComplaint.trim() || row.briefing,
    // Old feedback rows still carry removed metrics and fields, so parse first.
    ...summaryScore(
      row.result === null
        ? null
        : sessionScore({ mode: row.mode, feedback: FeedbackSchema.parse(row.result) }),
    ),
  }));

  return {
    sessionCount: rows.length,
    windowSize: DASHBOARD_WINDOW_SESSIONS,
    radar,
    trend,
    mostMissedCategories: missedCategories(evaluated),
    sessions: summaries,
    weakestMetric: weakestMetric(radar, window),
    timeEffectiveness,
  };
}
