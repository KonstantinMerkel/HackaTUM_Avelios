import type {
  Feedback,
  MedicalRecord,
  MetricResult,
  OrderedInvestigation,
  TranscriptMarker,
} from "@app/shared";
import {
  FeedbackSchema,
  computeSessionScore,
  essentialCostMinutes,
  findInvestigation,
} from "@app/shared";
import { asc, eq, sql } from "drizzle-orm";
import { getDecider } from "../decision/index.js";
import { db } from "../db/client.js";
import {
  feedback,
  personas,
  records,
  sessionInvestigations,
  sessions,
  utterances,
} from "../db/schema.js";
import type { TranscriptLine } from "./analysis.js";
import { buildChecklist, forgottenLabel, standardChecklist } from "./checklist.js";
import { assessInvestigations } from "./investigations.js";
import { buildFulfillment, computeMetrics, formatScore, metricLabel } from "./metrics.js";
import "./mock.js";
import {
  coverageFromSignals,
  traceFromSignals,
  fromDecider,
  fromLlm,
  type SessionSignals,
  type SignalContext,
} from "./signals.js";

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

function loadInvestigations(sessionId: string): OrderedInvestigation[] {
  return db
    .select()
    .from(sessionInvestigations)
    .where(eq(sessionInvestigations.sessionId, sessionId))
    .orderBy(asc(sessionInvestigations.orderedAtMs), sql`rowid`)
    .all()
    .map((row) => {
      const test = findInvestigation(row.testId);

      return {
        id: row.id,
        testId: row.testId,
        name: test?.name ?? row.testId,
        group: test?.group ?? "lab",
        result: row.result,
        costMinutes: row.costMinutes,
        orderedAtMs: row.orderedAtMs,
      };
    });
}

/**
 * Uses the decision model when one is configured and falls back to the text
 * LLM on any decision error, so a provider outage cannot break scoring.
 */
async function buildSignals(ctx: SignalContext): Promise<SessionSignals> {
  const decider = getDecider();

  if (decider) {
    try {
      return await fromDecider(decider, ctx);
    } catch (error) {
      console.warn(
        `Decision evaluation failed, falling back to the text LLM: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return fromLlm(ctx);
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
  const ordered = loadInvestigations(sessionId);
  const penaltyMs = ordered.reduce((sum, entry) => sum + entry.costMinutes, 0) * 60000;
  // The scored duration is the session clock: real time plus test penalties.
  const durationMs = Math.max(0, Math.round(endedAt - session.startedAt)) + penaltyMs;
  // Ordering what the case needs must not lower time effectiveness, so the
  // essential tests extend the hidden expected duration.
  const expectedDurationMs =
    (record.expectedDurationMinutes + essentialCostMinutes(record.investigations)) * 60000;
  const hardLimitMs = session.hardLimitMinutes * 60000;

  const suspectedDiagnosis = session.suspectedDiagnosis?.trim() ?? null;
  const enteredNextSteps = session.nextSteps?.trim() ?? null;
  const context: SignalContext = {
    transcript,
    checklist,
    persona: persona
      ? {
          baselineEmotion: persona.baselineEmotion,
          concerns: persona.concerns,
          healthLiteracy: persona.healthLiteracy,
        }
      : null,
    briefing: record.briefing,
    chiefComplaint: record.chiefComplaint,
    diagnosis: record.diagnosis,
    suspectedDiagnosis:
      suspectedDiagnosis && suspectedDiagnosis.length > 0 ? suspectedDiagnosis : null,
    nextSteps: enteredNextSteps && enteredNextSteps.length > 0 ? enteredNextSteps : null,
  };
  const [signals, investigations] = await Promise.all([
    buildSignals(context),
    assessInvestigations(
      { record: record as MedicalRecord, ordered, transcript },
      getDecider(),
    ),
  ]);
  const coverage = coverageFromSignals(checklist, signals);

  const { metrics, markers } = computeMetrics({
    mode: session.mode,
    transcript,
    checklist,
    signals,
    durationMs,
    expectedDurationMs,
    hardLimitMs,
    endReason: session.endReason ?? "student",
  });

  const fulfillment = buildFulfillment(checklist, coverage, transcript);

  const diagnosis =
    context.suspectedDiagnosis && signals.diagnosis
      ? {
          suspected: context.suspectedDiagnosis,
          actual: record.diagnosis,
          match: signals.diagnosis.match,
          explanation: signals.diagnosis.explanation,
        }
      : null;

  const nextSteps =
    context.nextSteps && signals.nextSteps
      ? {
          entered: context.nextSteps,
          correctness: signals.nextSteps.correctness,
          completeness: signals.nextSteps.completeness,
          explanation: signals.nextSteps.explanation,
        }
      : null;

  const forgotten = checklist
    .filter((entry) => (coverage.get(entry.itemId) ?? null) === null)
    .map(forgottenLabel);

  const unscored: Feedback = FeedbackSchema.parse({
    sessionId,
    metrics,
    wentWell: wentWell(metrics, markers),
    lacking: lacking(metrics, markers),
    forgotten,
    diagnosis,
    nextSteps,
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
    evaluator: signals.provider,
    trace: traceFromSignals(signals),
    investigations,
  });
  const value: Feedback = { ...unscored, score: computeSessionScore(unscored) };

  db.insert(feedback)
    .values({ sessionId, payload: value })
    .onConflictDoNothing()
    .run();

  return getFeedback(sessionId) ?? value;
}
