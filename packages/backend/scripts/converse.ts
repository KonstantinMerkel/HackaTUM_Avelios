/**
 * Drives a patient conversation in the backend and prints what the mood
 * assessment saw and decided.
 *
 * Usage, from the repo root:
 *   pnpm --filter @app/backend converse packages/backend/fixtures/mood-scenarios/rude-student.json
 *   pnpm --filter @app/backend converse <scenario.json> --mode voice --student-visible
 *   pnpm --filter @app/backend converse <scenario.json> --json
 *
 * The scenario is `{ recordId?, personaId?, mode?, turns: string[] }`. Without
 * a pair the scheduler draws one from the seeded library. Voice turns always
 * use the realtime mock (patient transcripts cannot be injected into a real
 * call) while the reply text and the mood assessment use the configured
 * runner, decider and LLM providers.
 *
 * The database defaults to a fresh temporary SQLite file, so the local app.db is
 * never touched. Set CONVERSE_DATABASE_URL to keep and reuse a file, and
 * CONVERSE_KEEP=1 to keep the temporary file after the run.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ChoiceAnswer, DecisionMockHandler } from "../src/decision/index.js";
import type { SimulatedConversation } from "../src/session/index.js";

const REALTIME_MOCK = "1";

interface ScenarioFile {
  recordId?: string;
  personaId?: string;
  mode?: "text" | "voice";
  turns: string[];
}

interface CliOptions {
  scenarioPath: string;
  mode?: "text" | "voice";
  studentVisible: boolean;
  json: boolean;
}

function usage(): string {
  return [
    "Usage: converse <scenario.json> [--mode text|voice] [--student-visible] [--json]",
    "",
    "Scenario: { \"recordId\"?: string, \"personaId\"?: string, \"mode\"?: \"text\" | \"voice\", \"turns\": string[] }",
    "  --mode             overrides the scenario mode (default text)",
    "  --student-visible  voice only: insert the student line before the patient turn",
    "  --json             print the full report as JSON",
    "",
    "Environment: .env is loaded when present. Set LLM_MOCK=1, DECISION_MOCK=1 and",
    "REALTIME_MOCK=1 for a fully offline run; real provider keys work for the reply",
    "and the mood assessment. CONVERSE_DATABASE_URL reuses a database, CONVERSE_KEEP=1",
    "keeps the temporary one.",
  ].join("\n");
}

function parseArgs(argv: string[]): CliOptions | undefined {
  let scenarioPath: string | undefined;
  let mode: "text" | "voice" | undefined;
  let studentVisible = false;
  let json = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      return undefined;
    }

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg === "--student-visible") {
      studentVisible = true;
      continue;
    }

    if (arg === "--mode") {
      const value = argv[index + 1];
      index += 1;

      if (value !== "text" && value !== "voice") {
        throw new Error("--mode needs text or voice");
      }

      mode = value;
      continue;
    }

    if (arg.startsWith("-")) {
      throw new Error(`Unknown option ${arg}`);
    }

    if (scenarioPath) {
      throw new Error(`Unexpected extra argument ${arg}`);
    }

    scenarioPath = arg;
  }

  if (!scenarioPath) {
    throw new Error("Missing scenario file");
  }

  return { scenarioPath, mode, studentVisible, json };
}

function readScenario(file: string): ScenarioFile {
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;

  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("The scenario must be a JSON object");
  }

  const scenario = parsed as ScenarioFile;

  if (!Array.isArray(scenario.turns) || scenario.turns.length === 0) {
    throw new Error('The scenario needs a non-empty "turns" string array');
  }

  if (scenario.turns.some((turn) => typeof turn !== "string" || !turn.trim())) {
    throw new Error('Every entry in "turns" must be a non-empty string');
  }

  if ((scenario.recordId === undefined) !== (scenario.personaId === undefined)) {
    throw new Error('Set both "recordId" and "personaId", or neither');
  }

  if (scenario.mode !== undefined && scenario.mode !== "text" && scenario.mode !== "voice") {
    throw new Error('"mode" must be "text" or "voice"');
  }

  return scenario;
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function padLeft(value: string, width: number): string {
  return value.length >= width ? value : " ".repeat(width - value.length) + value;
}

function shorten(value: string, width: number): string {
  const singleLine = value.replace(/\s+/g, " ").trim();

  return singleLine.length <= width ? singleLine : `${singleLine.slice(0, width - 3)}...`;
}

function formatConfidence(value: number | undefined): string {
  return value === undefined ? "n/a" : value.toFixed(2);
}

type MoodChoice =
  | "neutral"
  | "worried"
  | "scared"
  | "inPain"
  | "relieved"
  | "angry";

const MOOD_CHOICES: readonly MoodChoice[] = [
  "neutral",
  "worried",
  "scared",
  "inPain",
  "relieved",
  "angry",
];

function choiceAnswer(choice: MoodChoice, confidence: number): ChoiceAnswer {
  const probabilities = Object.fromEntries(
    MOOD_CHOICES.map((mood) => [mood, mood === choice ? confidence : 0.05]),
  );

  return { type: "choice", choice, probabilities, confidence };
}

/**
 * The generic decision mock always answers the first option, so an offline run
 * would show "neutral" for every scenario. This CLI-only handler reads the
 * visible conversation with simple keyword rules, the same way
 * `evaluation/decision-mock.ts` does for the evaluator. Real providers are
 * untouched: it is installed only when DECISION_MOCK=1.
 */
function registerOfflineMoodMock(register: (handler: DecisionMockHandler) => unknown): void {
  if (process.env.DECISION_MOCK !== "1") {
    return;
  }

  register(offlineMoodHandler);
  // stderr keeps --json output parseable.
  console.error("Offline mood mock: keyword heuristic on the visible conversation.");
}

function offlineMoodHandler(state: unknown): { mood: ChoiceAnswer } | undefined {
  const record = state as {
    role?: string;
    conversation?: Array<{ speaker?: string; text?: string }>;
  };

  if (record.role !== "mood") {
    return undefined;
  }

  const lines = record.conversation ?? [];
  const studentText = lines
    .filter((line) => line.speaker === "student")
    .map((line) => line.text ?? "")
    .join(" ");
  const patientText = lines
    .filter((line) => line.speaker === "patient")
    .map((line) => line.text ?? "")
    .join(" ");

  let choice: MoodChoice = "neutral";

  if (
    /wasting my time|stop complaining|nobody cares|ridiculous|get to the point|keep it short|yes or no|that is enough/i.test(
      studentText,
    )
  ) {
    choice = "angry";
  } else if (
    /heart attack|cancer|i am sorry|i am afraid|results came back|bad news/i.test(studentText)
  ) {
    choice = "scared";
  } else if (
    /no sign|clear|going to be fine|take care of you|not dangerous|nothing serious/i.test(
      studentText,
    )
  ) {
    choice = "relieved";
  } else if (/pain|hurts|tight|aching|sore/i.test(patientText)) {
    choice = "inPain";
  } else if (/worried|scared|afraid|anxious/i.test(patientText)) {
    choice = "worried";
  }

  return { mood: choiceAnswer(choice, 0.9) };
}

function printReport(report: SimulatedConversation): void {
  console.log(
    `Conversation: ${report.mode} mode, session ${report.sessionId}, patient ${report.patientName}`,
  );
  console.log(`Pair: record ${report.recordId}, persona ${report.personaId}`);
  console.log(
    `Voice student text visible: ${report.voiceStudentTextVisible ? "yes" : "no (production behaviour)"}`,
  );
  console.log("");

  const rows = report.turns.flatMap((turn) => {
    if (turn.assessments.length === 0) {
      return [
        {
          turn: String(turn.turn),
          student: shorten(turn.student, 30),
          reply: shorten(turn.patientReply, 34),
          provider: "-",
          choice: "-",
          confidence: "-",
          score: "-",
          outcome: "no assessment",
          mood: turn.storedMood ?? "-",
        },
      ];
    }

    return turn.assessments.map((assessment) => ({
      turn: String(turn.turn),
      student: shorten(turn.student, 30),
      reply: shorten(turn.patientReply, 34),
      provider: assessment.provider,
      choice: assessment.rawChoice ?? "-",
      confidence: formatConfidence(assessment.confidence),
      score: formatConfidence(assessment.score),
      outcome: assessment.outcome,
      mood: turn.storedMood ?? "-",
    }));
  });

  const headers = {
    turn: "Turn",
    student: "Student",
    reply: "Patient reply",
    provider: "Provider",
    choice: "Choice",
    confidence: "Conf",
    score: "Score",
    outcome: "Outcome",
    mood: "Stored mood",
  };
  const widths = Object.fromEntries(
    Object.keys(headers).map((key) => [
      key,
      Math.max(
        headers[key as keyof typeof headers].length,
        ...rows.map((row) => row[key as keyof typeof row].length),
      ),
    ]),
  ) as Record<keyof typeof headers, number>;

  console.log(
    [
      pad(headers.turn, widths.turn),
      pad(headers.student, widths.student),
      pad(headers.reply, widths.reply),
      pad(headers.provider, widths.provider),
      pad(headers.choice, widths.choice),
      padLeft(headers.confidence, widths.confidence),
      padLeft(headers.score, widths.score),
      pad(headers.outcome, widths.outcome),
      pad(headers.mood, widths.mood),
    ].join("  "),
  );

  for (const row of rows) {
    console.log(
      [
        pad(row.turn, widths.turn),
        pad(row.student, widths.student),
        pad(row.reply, widths.reply),
        pad(row.provider, widths.provider),
        pad(row.choice, widths.choice),
        padLeft(row.confidence, widths.confidence),
        padLeft(row.score, widths.score),
        pad(row.outcome, widths.outcome),
        pad(row.mood, widths.mood),
      ].join("  "),
    );
  }

  console.log("");
  console.log(
    "Outcome: changed/same = answer accepted; kept_* = previous mood kept. Provider none means no usable answer.",
  );
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (!options) {
    return;
  }

  const scenarioPath = path.resolve(process.cwd(), options.scenarioPath);
  const scenario = readScenario(scenarioPath);
  const mode = options.mode ?? scenario.mode ?? "text";

  // The session module logs one line per assessment on stdout. Keep --json
  // parseable by sending those lines to stderr instead.
  if (options.json) {
    console.info = (...args: unknown[]) => console.error(...args);
  }

  // Voice simulation reproduces the sideband, so it always runs against the
  // mock. The reply text and mood still use the configured providers.
  process.env.REALTIME_MOCK = REALTIME_MOCK;
  process.env.EMBEDDINGS ??= "hash";

  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), "colloquium-converse-"));
  const keepDatabase = process.env.CONVERSE_KEEP === "1";
  const databasePath =
    process.env.CONVERSE_DATABASE_URL ?? path.join(temporaryDirectory, "converse.db");
  process.env.DATABASE_URL = databasePath;

  const { db } = await import("../src/db/client.js");
  const { seedIfEmpty } = await import("../src/import/index.js");
  const { simulateConversation, resetVoiceRuntime } = await import("../src/session/index.js");
  const { registerDecisionMockHandler } = await import("../src/decision/index.js");

  registerOfflineMoodMock(registerDecisionMockHandler);

  try {
    await seedIfEmpty();

    const report = await simulateConversation({
      mode,
      recordId: scenario.recordId,
      personaId: scenario.personaId,
      turns: scenario.turns,
      voiceStudentTextVisible: options.studentVisible,
    });

    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      printReport(report);
    }
  } finally {
    resetVoiceRuntime();
    db.$client.close();

    if (!process.env.CONVERSE_DATABASE_URL && !keepDatabase) {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
}

main().catch((error: unknown) => {
  console.error(`converse failed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
