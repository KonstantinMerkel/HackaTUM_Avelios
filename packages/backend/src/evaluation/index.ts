import type { Feedback, MedicalRecord, MetricResult, TranscriptMarker } from "@app/shared";
import { FeedbackSchema } from "@app/shared";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "../db/client.js";
import { feedback, personas, records, sessions, utterances } from "../db/schema.js";
import {
  analyseChecklistCoverage,
  analyseEmpathy,
  compareDiagnosis,
  type EmpathyAnalysis,
  type TranscriptLine,
} from "./analysis.js";
import { buildChecklist, forgottenLabel, standardChecklist } from "./checklist.js";
import { buildFulfillment, computeMetrics, formatScore, metricLabel } from "./metrics.js";
import "./mock.js";

export { standardChecklist } from "./checklist.js";

export type FeedbackStatus = "missing" | "active" | "ready";

/** Whether a session can be scored, without loading its transcript. */
export function getSessionFeedbackStatus(sessionId: string): FeedbackStatus {
  const row = db
    .select({ status: sessions.status })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .get();

  if (!row) {
    return "missing";
  }

  return row.status === "ended" ? "ready" : "active";
}

/** Reads persisted feedback, or undefined if the session has not been scored. */
export function getFeedback(sessionId: string): Feedback | undefined {
  const row = db
    .select({ payload: feedback.payload })
    .from(feedback)
    .where(eq(feedback.sessionId, sessionId))
    .get();

  return row ? FeedbackSchema.parse(row.payload) : undefined;
}

function metricWithExample(metric: MetricResult, marker: TranscriptMarker | undefined): string {
  const base = `${metricLabel(metric.key)} (${formatScore(metric.score)}): ${metric.summary}`;
  return marker ? `${base} Example: "${marker.note}"` : base;
}

function wentWell(metrics: MetricResult[], markers: TranscriptMarker[]): string[] {
  return metrics
    .filter((metric) => metric.score !== null && metric.score >= 70)
    .map((metric) =>
      metricWithExample(
        metric,
        markers.find((marker) => marker.metric === metric.key && marker.kind === "positive"),
      ),
    );
}

function lacking(metrics: MetricResult[], markers: TranscriptMarker[]): string[] {
  return metrics
    .filter((metric) => metric.score !== null && metric.score < 70)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
    .slice(0, 3)
    .map((metric) =>
      metricWithExample(
        metric,
        markers.find((marker) => marker.metric === metric.key && marker.kind === "negative"),
      ),
    );
}

function loadTranscript(sessionId: string): TranscriptLine[] {
  return db
    .select()
    .from(utterances)
    .where(eq(utterances.sessionId, sessionId))
    .orderBy(asc(utterances.startMs), sql`rowid`)
    .all()
    .map((row) => ({
      id: row.id,
      speaker: row.speaker,
      text: row.text,
      startMs: row.startMs,
      endMs: row.endMs,
    }));
}

function emptyEmpathy(): EmpathyAnalysis {
  return { opportunities: [] };
}

/**
 * Scores a finished session and persists the result in the feedback table.
 * Safe to call twice: an existing result is returned without re-scoring.
 */
export async function evaluateSession(sessionId: string): Promise<Feedback> {
  const existing = getFeedback(sessionId);

  if (existing) {
    return existing;
  }

  const session = db.select().from(sessions).where(eq(sessions.id, sessionId)).get();

  if (!session) {
    throw new Error("Session not found");
  }

  if (session.status !== "ended") {
    throw new Error("Session is still active");
  }

  const record = db.select().from(records).where(eq(records.id, session.recordId)).get();

  if (!record) {
    throw new Error("Session record not found");
  }

  const persona = db
    .select()
    .from(personas)
    .where(eq(personas.id, session.personaId))
    .get();

  const transcript = loadTranscript(sessionId);
  const checklist = buildChecklist(record as MedicalRecord);
  const lastUtteranceEndMs = transcript.reduce(
    (latest, line) => Math.max(latest, line.endMs),
    0,
  );
  const endedAt = session.endedAt ?? session.startedAt + lastUtteranceEndMs;
  const durationMs = Math.max(0, Math.round(endedAt - session.startedAt));
  const expectedDurationMs = record.expectedDurationMinutes * 60000;

  const coverage = await analyseChecklistCoverage(checklist, transcript);
  const empathy = persona
    ? await analyseEmpathy(
        {
          baselineEmotion: persona.baselineEmotion,
          concerns: persona.concerns,
        },
        transcript,
      )
    : emptyEmpathy();

  const { metrics, markers } = computeMetrics({
    mode: session.mode,
    transcript,
    checklist,
    coverage,
    empathy,
    durationMs,
    expectedDurationMs,
  });

  const fulfillment = buildFulfillment(checklist, coverage, transcript);

  const suspectedDiagnosis = session.suspectedDiagnosis?.trim();
  const diagnosis =
    suspectedDiagnosis && suspectedDiagnosis.length > 0
      ? await compareDiagnosis(suspectedDiagnosis, record.diagnosis)
      : null;

  const forgotten = checklist
    .filter((entry) => (coverage.get(entry.itemId) ?? null) === null)
    .map(forgottenLabel);

  const value: Feedback = FeedbackSchema.parse({
    sessionId,
    metrics,
    wentWell: wentWell(metrics, markers),
    lacking: lacking(metrics, markers),
    forgotten,
    diagnosis,
    fulfillment,
    markers,
    checklist: checklist.map((entry) => ({
      itemId: entry.itemId,
      source: entry.source,
      category: entry.category,
      finding: entry.finding,
      covered: (coverage.get(entry.itemId) ?? null) !== null,
      coveredAtUtteranceId: coverage.get(entry.itemId) ?? null,
    })),
    durationMs,
    expectedDurationMs,
  });

  db.insert(feedback)
    .values({ sessionId, payload: value })
    .onConflictDoNothing()
    .run();

  return getFeedback(sessionId) ?? value;
}
