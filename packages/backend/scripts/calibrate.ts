/**
 * Compares evaluation providers on a fixed set of transcripts.
 *
 * Scores every scenario through the decision path (TypeSafe Jev when
 * TYPESAFE_API_KEY is set, otherwise the decision mock with DECISION_MOCK=1)
 * and the text LLM path (Groq when GROQ_API_KEY is set, otherwise the
 * evaluator mock with LLM_MOCK=1), then prints all metric scores and the number
 * of uncertain transcript markers. Uses a temporary SQLite database.
 *
 * Usage, from the repo root:
 *   LLM_MOCK=1 DECISION_MOCK=1 pnpm --filter @app/backend calibrate
 */

import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ChecklistItem, MedicalRecord, MetricKey, Persona, TranscriptMarker } from "@app/shared";

type Speaker = "student" | "patient";

interface ScenarioFixture {
  id: string;
  label: string;
  concerns?: string[];
  endedAtOffsetMs?: number;
  lineStepMs?: number;
  lineDurationMs?: number;
  suspectedDiagnosis?: string;
  recordOverrides?: { checklist?: ChecklistItem[] };
  utterances: [Speaker, string][];
}

interface ScenarioFile {
  description: string;
  record: Omit<MedicalRecord, "id">;
  persona: Omit<Persona, "id">;
  scenarios: ScenarioFixture[];
}

type ProviderVariant = "decider" | "llm";

const fixturePath = path.resolve(import.meta.dirname, "../fixtures/evaluation-scenarios.json");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as ScenarioFile;
const METRIC_COLUMNS: MetricKey[] = [
  "conversationBalance",
  "empathy",
  "goalDirectedness",
  "layComprehensibility",
  "timeEffectiveness",
];

function providerLabel(variant: ProviderVariant): string {
  if (variant === "decider") {
    return process.env.TYPESAFE_API_KEY ? "Jev" : "decision mock";
  }

  return process.env.GROQ_API_KEY && process.env.LLM_MOCK !== "1" ? "Groq" : "LLM mock";
}

function deciderAvailable(): boolean {
  return process.env.DECISION_MOCK === "1" || Boolean(process.env.TYPESAFE_API_KEY);
}

function configureProvider(variant: ProviderVariant): void {
  if (variant === "decider") {
    if (process.env.TYPESAFE_API_KEY) {
      delete process.env.DECISION_MOCK;
    } else {
      process.env.DECISION_MOCK = "1";
    }
  } else {
    delete process.env.DECISION_MOCK;
    delete process.env.TYPESAFE_API_KEY;
  }
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function padLeft(value: string, width: number): string {
  return value.length >= width ? value : " ".repeat(width - value.length) + value;
}

function formatScore(score: number | null): string {
  return score === null ? "n/a" : String(Math.round(score));
}

async function main(): Promise<void> {
  if (!deciderAvailable()) {
    throw new Error(
      "No decider is configured. Set DECISION_MOCK=1 or TYPESAFE_API_KEY before running the calibration.",
    );
  }

  const tempDir = mkdtempSync(path.join(tmpdir(), "colloquium-calibration-"));
  process.env.DATABASE_URL = path.join(tempDir, "calibration.db");

  const [{ db }, { evaluateSession }, { resetDecider }, { ensureEvaluationDecisionMock }, schema] =
    await Promise.all([
      import("../src/db/client.js"),
      import("../src/evaluation/index.js"),
      import("../src/decision/index.js"),
      import("../src/evaluation/decision-mock.js"),
      import("../src/db/schema.js"),
    ]);
  const { feedback, records, personas, sessions, utterances } = schema;

  try {
    db.delete(feedback).run();
    db.delete(utterances).run();
    db.delete(sessions).run();
    db.delete(personas).run();
    db.delete(records).run();

    const rows: {
      scenario: string;
      variant: ProviderVariant;
      evaluator: string;
      scores: Record<MetricKey, number | null>;
      uncertain: number;
    }[] = [];

    for (const variant of ["decider", "llm"] as const) {
      configureProvider(variant);
      resetDecider();
      ensureEvaluationDecisionMock();

      for (const scenario of fixture.scenarios) {
        const sessionId = `calibration-${scenario.id}-${variant}`;
        const recordId = `record-${scenario.id}-${variant}`;
        const personaId = `persona-${scenario.id}-${variant}`;
        const record: MedicalRecord = {
          ...fixture.record,
          ...scenario.recordOverrides,
          id: recordId,
        };
        const persona: Persona = {
          ...fixture.persona,
          id: personaId,
          concerns: scenario.concerns ?? fixture.persona.concerns,
        };

        db.insert(records)
          .values({
            id: recordId,
            contentHash: `hash-${recordId}`,
            source: record.source,
            age: record.age,
            sex: record.sex,
            chiefComplaint: record.chiefComplaint,
            historyOfPresentIllness: record.historyOfPresentIllness,
            preExistingConditions: record.preExistingConditions,
            medication: record.medication,
            allergies: record.allergies,
            familyHistory: record.familyHistory,
            socialHistory: record.socialHistory,
            diagnosis: record.diagnosis,
            topics: record.topics,
            complexity: record.complexity,
            expectedDurationMinutes: record.expectedDurationMinutes,
            hardLimitMinutes: record.hardLimitMinutes,
            briefing: record.briefing,
            checklist: record.checklist,
          })
          .onConflictDoNothing()
          .run();

        db.insert(personas)
          .values({
            id: personaId,
            contentHash: `hash-${personaId}`,
            personalityTraits: persona.personalityTraits,
            baselineEmotion: persona.baselineEmotion,
            talkativeness: persona.talkativeness,
            healthLiteracy: persona.healthLiteracy,
            speechStyle: persona.speechStyle,
            concerns: persona.concerns,
          })
          .onConflictDoNothing()
          .run();

        const startedAt = 1_000_000;
        db.insert(sessions)
          .values({
            id: sessionId,
            recordId,
            personaId,
            patientName: "Anna Weber",
            voice: "female-1",
            concernsAttachment: "Worried the chest pain is a heart attack.",
            mode: "text",
            status: "ended",
            startedAt,
            endedAt: startedAt + (scenario.endedAtOffsetMs ?? 20_000),
            hardLimitMinutes: 20,
            suspectedDiagnosis: scenario.suspectedDiagnosis ?? null,
            endReason: "student",
          })
          .run();

        const stepMs = scenario.lineStepMs ?? 8_000;
        const lineMs = scenario.lineDurationMs ?? 4_000;
        db.insert(utterances)
          .values(
            scenario.utterances.map(([speaker, text], index) => ({
              id: `${sessionId}-u${index}`,
              sessionId,
              speaker,
              text,
              startMs: index * stepMs,
              endMs: index * stepMs + lineMs,
            })),
          )
          .run();

        const result = await evaluateSession(sessionId);
        const scores = Object.fromEntries(
          METRIC_COLUMNS.map((key) => [
            key,
            result.metrics.find((metric) => metric.key === key)?.score ?? null,
          ]),
        ) as Record<MetricKey, number | null>;

        rows.push({
          scenario: scenario.label,
          variant,
          evaluator: result.evaluator ?? "unset",
          scores,
          uncertain: result.markers.filter((marker: TranscriptMarker) => marker.uncertain).length,
        });
      }
    }

    const scenarioWidth = Math.max(...rows.map((row) => row.scenario.length), "Scenario".length);
    const providerWidth = Math.max(
      ...rows.map((row) => providerLabel(row.variant).length),
      "Provider".length,
    );

    console.log(`Evaluation calibration: ${fixture.scenarios.length} scenarios, text mode`);
    console.log(
      `Providers: decider = ${providerLabel("decider")}, llm = ${providerLabel("llm")}`,
    );
    console.log("");
    console.log(
      [
        pad("Scenario", scenarioWidth),
        pad("Provider", providerWidth),
        pad("Scored", 6),
        ...METRIC_COLUMNS.map((key) => padLeft(key, key.length > 8 ? key.length : 8)),
        padLeft("Uncertain", 9),
      ].join("  "),
    );

    for (const row of rows) {
      console.log(
        [
          pad(row.scenario, scenarioWidth),
          pad(providerLabel(row.variant), providerWidth),
          pad(row.evaluator, 6),
          ...METRIC_COLUMNS.map((key) => padLeft(formatScore(row.scores[key]), key.length > 8 ? key.length : 8)),
          padLeft(String(row.uncertain), 9),
        ].join("  "),
      );
    }

    console.log("");
    console.log("Metric columns: conversationBalance, empathy, goalDirectedness, layComprehensibility, timeEffectiveness.");
    console.log("Uncertain counts transcript markers whose signal stayed below the confidence threshold.");
  } finally {
    db.$client.close();
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`calibration failed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
