import type { ChecklistItem, NewMedicalRecord, NewPersona } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../db/client.js";
import {
  feedback,
  personas,
  records,
  sessionDrafts,
  sessions,
  utterances,
} from "../db/schema.js";
import {
  registerDecisionMockHandler,
  resetDecider,
  resetDecisionMockHandlers,
} from "../decision/index.js";
import { registerMockHandler, resetMockHandlers } from "../llm/index.js";
import { resetRealtime, resetRealtimeMock } from "../realtime/index.js";
import { resetVoiceRuntime } from "./index.js";
import { simulateConversation } from "./simulate.js";

const RUDE_TURN =
  "You are wasting my time. Stop complaining and answer the questions.";

const checklist: ChecklistItem[] = [
  { id: "c1", category: "current complaint", finding: "pain radiates to the left arm" },
];

function recordValues(): NewMedicalRecord {
  return {
    source: "test",
    age: 54,
    sex: "female",
    chiefComplaint: "chest pain for two days",
    historyOfPresentIllness:
      "The pain started two days ago while walking upstairs. It feels tight and spreads to the left arm.",
    preExistingConditions: ["hypertension"],
    medication: ["metoprolol"],
    allergies: ["penicillin"],
    familyHistory: ["father had a heart attack at 60"],
    socialHistory: ["smokes 10 cigarettes per day", "works as a teacher"],
    diagnosis: "acute myocardial infarction",
    topics: ["acute chest pain", "cardiology"],
    complexity: "medium",
    expectedDurationMinutes: 12,
    hardLimitMinutes: 18,
    briefing: "A 54-year-old woman presents with chest pain.",
    checklist,
  };
}

function personaValues(): NewPersona {
  return {
    personalityTraits: ["anxious", "polite"],
    baselineEmotion: "worried",
    talkativeness: "medium",
    healthLiteracy: "low",
    speechStyle: "short answers",
    concerns: ["fear of a heart attack"],
  };
}

function seedPair(suffix = "1"): { recordId: string; personaId: string } {
  const recordId = `record-${suffix}`;
  const personaId = `persona-${suffix}`;

  db.insert(records)
    .values({ id: recordId, contentHash: `hash-${recordId}`, ...recordValues() })
    .run();
  db.insert(personas)
    .values({ id: personaId, contentHash: `hash-${personaId}`, ...personaValues() })
    .run();

  return { recordId, personaId };
}

/**
 * Answers angry only when a student line in the state is rude, and neutral
 * otherwise. This makes the visible context the deciding factor.
 */
function registerRudeMoodHandler(): void {
  registerDecisionMockHandler((state) => {
    const record = state as {
      role?: string;
      conversation?: Array<{ speaker?: string; text?: string }>;
    };

    if (record.role !== "mood") {
      return undefined;
    }

    const rude = (record.conversation ?? []).some(
      (line) =>
        line.speaker === "student" &&
        /wasting my time|stop complaining|nobody cares/i.test(line.text ?? ""),
    );

    return {
      mood: {
        type: "choice",
        choice: rude ? "angry" : "neutral",
        probabilities: {
          neutral: rude ? 0.02 : 0.95,
          worried: 0.01,
          scared: 0.01,
          inPain: 0.01,
          relieved: 0.01,
          angry: rude ? 0.95 : 0.02,
        },
        confidence: 0.95,
      },
    };
  });
}

beforeEach(() => {
  process.env.REALTIME_MOCK = "1";
  process.env.DECISION_MOCK = "1";
  delete process.env.TYPESAFE_API_KEY;
  resetDecider();
  resetRealtime();
  resetRealtimeMock();
  resetVoiceRuntime();
  resetDecisionMockHandlers();
  resetMockHandlers();

  db.delete(utterances).run();
  db.delete(feedback).run();
  db.delete(sessionDrafts).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
});

afterEach(() => {
  resetVoiceRuntime();
  resetRealtimeMock();
  resetRealtime();
  resetDecisionMockHandlers();
  resetMockHandlers();
  delete process.env.REALTIME_MOCK;
  delete process.env.DECISION_MOCK;
  resetDecider();
});

describe("simulateConversation", () => {
  it("streams and stores an angry mood for a rude turn in text mode", async () => {
    const pair = seedPair();
    registerMockHandler("runner", () => "I do not want to talk about that.");
    registerRudeMoodHandler();

    const report = await simulateConversation({
      mode: "text",
      ...pair,
      turns: [RUDE_TURN],
    });

    expect(report.turns).toHaveLength(1);
    expect(report.turns[0]?.patientReply).toBe("I do not want to talk about that.");
    expect(report.turns[0]?.moodEvents).toContain("angry");
    expect(report.turns[0]?.storedMood).toBe("angry");

    const [assessment] = report.turns[0]?.assessments ?? [];

    expect(assessment).toMatchObject({
      mood: "angry",
      previousMood: "worried",
      provider: "mock",
      rawChoice: "angry",
      confidence: 0.95,
      outcome: "changed",
      // Only the student turn is visible when the assessment starts.
      contextLines: 1,
    });
    expect(assessment?.state.conversation).toEqual([
      { speaker: "student", text: RUDE_TURN },
    ]);
  });

  it("voice keeps the student lines out of the assessment in production shape", async () => {
    const pair = seedPair();
    registerMockHandler("runner", () => "I would rather not say.");
    registerRudeMoodHandler();

    const report = await simulateConversation({
      mode: "voice",
      ...pair,
      turns: [RUDE_TURN, "Nobody cares about your feelings."],
    });

    expect(report.voiceStudentTextVisible).toBe(false);
    expect(report.turns).toHaveLength(2);
    // No streamed mood in voice mode; the face is read through the stored mood.
    expect(report.turns.flatMap((turn) => turn.moodEvents)).toEqual([]);
    expect(report.trace).toHaveLength(2);

    for (const assessment of report.trace) {
      const conversation = assessment.state.conversation as Array<{ speaker: string }>;

      expect(conversation.length).toBeGreaterThan(0);
      expect(conversation.every((line) => line.speaker === "patient")).toBe(true);
      expect(JSON.stringify(assessment.state)).not.toContain("wasting my time");
      expect(JSON.stringify(assessment.state)).not.toContain("Nobody cares");
    }

    // The decider only ever saw patient lines, so the patient never turns angry.
    expect(report.turns.at(-1)?.storedMood).toBe("neutral");
    expect(report.turns.at(-1)?.storedMood).not.toBe("angry");
  });

  it("voice turns angry when the student text is made visible", async () => {
    const pair = seedPair();
    registerMockHandler("runner", () => "I would rather not say.");
    registerRudeMoodHandler();

    const report = await simulateConversation({
      mode: "voice",
      ...pair,
      turns: [RUDE_TURN],
      voiceStudentTextVisible: true,
    });

    expect(report.voiceStudentTextVisible).toBe(true);
    expect(report.turns[0]?.storedMood).toBe("angry");
    expect(report.turns[0]?.moodEvents).toEqual([]);

    const conversation = report.turns[0]?.assessments[0]?.state.conversation;

    expect(conversation).toEqual([
      { speaker: "student", text: RUDE_TURN },
      { speaker: "patient", text: "I would rather not say." },
    ]);
  });
});
