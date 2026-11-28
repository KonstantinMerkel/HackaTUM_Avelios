import type { Persona } from "@app/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  registerDecisionMockHandler,
  resetDecider,
  resetDecisionMockHandlers,
} from "../decision/index.js";
import { registerMockHandler, resetMockHandlers } from "../llm/index.js";
import { assessMood, assessMoodDetailed, type MoodContext } from "./mood.js";

function testPersona(): Persona {
  return {
    id: "persona-1",
    personalityTraits: ["anxious", "polite"],
    baselineEmotion: "worried",
    talkativeness: "medium",
    healthLiteracy: "low",
    speechStyle: "short answers",
    concerns: ["fear of a heart attack"],
  };
}

function moodContext(overrides: Partial<MoodContext> = {}): MoodContext {
  return {
    persona: testPersona(),
    briefing: "A 54-year-old woman presents with chest pain.",
    previousMood: "worried",
    utterances: [
      { speaker: "student", text: "How are you feeling about all this?" },
      { speaker: "patient", text: "A bit anxious, to be honest." },
      { speaker: "student", text: "I am afraid you are going to have a heart attack." },
    ],
    ...overrides,
  };
}

function useDecisionMock(): void {
  process.env.DECISION_MOCK = "1";
  delete process.env.TYPESAFE_API_KEY;
  resetDecider();
}

function useLlmOnly(): void {
  delete process.env.DECISION_MOCK;
  delete process.env.TYPESAFE_API_KEY;
  resetDecider();
}

afterEach(() => {
  useLlmOnly();
  resetDecisionMockHandlers();
  resetMockHandlers("mood");
});

describe("assessMood", () => {
  it("asks the decider a single choice question and follows a confident answer", async () => {
    useDecisionMock();
    let asked: Record<string, { type: string; criteria?: unknown }> | undefined;
    const unregister = registerDecisionMockHandler((state, questions) => {
      if ((state as { role?: string }).role !== "mood") {
        return undefined;
      }

      asked = questions;
      return {
        mood: {
          type: "choice",
          choice: "scared",
          probabilities: {
            neutral: 0.05,
            worried: 0.1,
            scared: 0.75,
            inPain: 0.05,
            relieved: 0.05,
          },
          confidence: 0.9,
        },
      };
    });

    try {
      await expect(assessMood(moodContext())).resolves.toBe("scared");
      expect(asked?.mood?.type).toBe("choice");
      expect(Object.keys((asked?.mood?.criteria as object) ?? {})).toEqual([
        "neutral",
        "worried",
        "scared",
        "inPain",
        "relieved",
        "angry",
        "hurt",
      ]);
    } finally {
      unregister();
    }
  });

  it("answers angry for a rude student turn through the decision mock", async () => {
    useDecisionMock();
    const unregister = registerDecisionMockHandler((state) => {
      const record = state as {
        role?: string;
        conversation?: Array<{ speaker?: string; text?: string }>;
      };

      if (record.role !== "mood") {
        return undefined;
      }

      const last = record.conversation?.[record.conversation.length - 1];
      const rude =
        last?.speaker === "student" &&
        /wasting my time|stop complaining|nonsense|calm down/i.test(last.text ?? "");

      return {
        mood: {
          type: "choice",
          choice: rude ? "angry" : "neutral",
          probabilities: {
            neutral: rude ? 0.05 : 0.9,
            worried: 0.02,
            scared: 0.01,
            inPain: 0.01,
            relieved: 0.01,
            angry: rude ? 0.9 : 0.02,
          },
          confidence: 0.9,
        },
      };
    });

    try {
      await expect(
        assessMood(
          moodContext({
            utterances: [
              { speaker: "patient", text: "I have had this cough for three weeks." },
              {
                speaker: "student",
                text: "You are wasting my time, stop complaining and answer the questions.",
              },
            ],
          }),
        ),
      ).resolves.toBe("angry");
    } finally {
      unregister();
    }
  });

  it("keeps the previous mood when the score is below the mood threshold", async () => {
    useDecisionMock();
    const unregister = registerDecisionMockHandler(() => ({
      mood: {
        type: "choice",
        choice: "scared",
        probabilities: {
          neutral: 0.2,
          worried: 0.2,
          scared: 0.4,
          inPain: 0.1,
          relieved: 0.1,
        },
        confidence: 0.4,
      },
    }));

    try {
      await expect(assessMood(moodContext({ previousMood: "worried" }))).resolves.toBe(
        "worried",
      );
    } finally {
      unregister();
    }
  });

  it("reports the provider, raw choice and outcome of a gated answer", async () => {
    useDecisionMock();
    const unregister = registerDecisionMockHandler(() => ({
      mood: {
        type: "choice",
        choice: "scared",
        probabilities: {
          neutral: 0.1,
          worried: 0.2,
          scared: 0.4,
          inPain: 0.1,
          relieved: 0.1,
          angry: 0.1,
        },
        confidence: 0.4,
      },
    }));

    try {
      const assessment = await assessMoodDetailed(moodContext({ previousMood: "worried" }));

      expect(assessment).toMatchObject({
        mood: "worried",
        previousMood: "worried",
        provider: "mock",
        rawChoice: "scared",
        confidence: 0.4,
        score: 0.4,
        outcome: "kept_low_confidence",
        contextLines: 3,
      });
      // The provider gets no previous mood: it is a prior the model confirms,
      // so it would keep a worried or scared face from ever easing.
      expect(assessment.state).not.toHaveProperty("previousMood");
      expect(assessment.state.role).toBe("mood");
      expect(assessment.latencyMs).toBeGreaterThanOrEqual(0);
      expect(assessment.error).toBeUndefined();
    } finally {
      unregister();
    }
  });

  it("stores a hurt answer as the angry face and keeps the raw choice", async () => {
    useDecisionMock();
    const unregister = registerDecisionMockHandler(() => ({
      mood: {
        type: "choice",
        choice: "hurt",
        probabilities: {
          neutral: 0.02,
          worried: 0.03,
          scared: 0.02,
          inPain: 0.02,
          relieved: 0.01,
          angry: 0.1,
          hurt: 0.8,
        },
        confidence: 0.8,
      },
    }));

    try {
      const assessment = await assessMoodDetailed(moodContext({ previousMood: "neutral" }));

      expect(assessment).toMatchObject({
        mood: "angry",
        previousMood: "neutral",
        provider: "mock",
        rawChoice: "hurt",
        confidence: 0.8,
        score: 0.9,
        outcome: "changed",
      });
    } finally {
      unregister();
    }
  });

  it("scores angry and hurt by their combined probability mass", async () => {
    useDecisionMock();
    // The top probability is below the gate, but the two negative faces
    // together are not: this is what an insult split between angry and hurt
    // looks like.
    const unregister = registerDecisionMockHandler(() => ({
      mood: {
        type: "choice",
        choice: "angry",
        probabilities: {
          neutral: 0.05,
          worried: 0.05,
          scared: 0.05,
          inPain: 0,
          relieved: 0,
          angry: 0.45,
          hurt: 0.4,
        },
        confidence: 0.45,
      },
    }));

    try {
      const assessment = await assessMoodDetailed(moodContext({ previousMood: "neutral" }));

      expect(assessment).toMatchObject({
        mood: "angry",
        rawChoice: "angry",
        confidence: 0.45,
        outcome: "changed",
      });
      expect(assessment.score).toBeCloseTo(0.85, 10);
    } finally {
      unregister();
    }
  });

  it("keeps the previous mood when the combined angry and hurt mass is low", async () => {
    useDecisionMock();
    const unregister = registerDecisionMockHandler(() => ({
      mood: {
        type: "choice",
        choice: "hurt",
        probabilities: {
          neutral: 0.2,
          worried: 0.3,
          scared: 0.05,
          inPain: 0.05,
          relieved: 0.05,
          angry: 0.2,
          hurt: 0.15,
        },
        confidence: 0.2,
      },
    }));

    try {
      const assessment = await assessMoodDetailed(moodContext({ previousMood: "worried" }));

      expect(assessment).toMatchObject({
        mood: "worried",
        rawChoice: "hurt",
        score: 0.35,
        outcome: "kept_low_confidence",
      });
    } finally {
      unregister();
    }
  });

  it("reports no provider when both the decider and the LLM fail", async () => {
    useDecisionMock();
    const unregisterDecision = registerDecisionMockHandler(() => {
      throw new Error("decision provider down");
    });
    const unregisterLlm = registerMockHandler("mood", () => {
      throw new Error("LLM unavailable");
    });

    try {
      const assessment = await assessMoodDetailed(moodContext({ previousMood: "inPain" }));

      expect(assessment).toMatchObject({
        mood: "inPain",
        previousMood: "inPain",
        provider: "none",
        outcome: "kept_error",
      });
      expect(assessment.error).toContain("decision provider down");
      expect(assessment.error).toContain("LLM unavailable");
    } finally {
      unregisterDecision();
      unregisterLlm();
    }
  });

  it("falls back to the text LLM when the decider throws", async () => {
    useDecisionMock();
    const unregisterDecision = registerDecisionMockHandler(() => {
      throw new Error("decision provider down");
    });
    const unregisterLlm = registerMockHandler("mood", () => ({
      mood: "relieved",
      confidence: 0.92,
    }));

    try {
      await expect(assessMood(moodContext())).resolves.toBe("relieved");
    } finally {
      unregisterDecision();
      unregisterLlm();
    }
  });

  it("keeps the previous mood when every provider fails", async () => {
    useDecisionMock();
    const unregisterDecision = registerDecisionMockHandler(() => {
      throw new Error("decision provider down");
    });
    const unregisterLlm = registerMockHandler("mood", () => {
      throw new Error("LLM unavailable");
    });

    try {
      await expect(assessMood(moodContext({ previousMood: "inPain" }))).resolves.toBe(
        "inPain",
      );
    } finally {
      unregisterDecision();
      unregisterLlm();
    }
  });

  it("sends only the visible conversation and persona style to the LLM", async () => {
    useLlmOnly();
    let payload = "";
    let instructions = "";
    const unregister = registerMockHandler("mood", (messages) => {
      payload =
        messages.find((message) => message.role === "user")?.content ?? "";
      instructions =
        messages.find((message) => message.role === "system")?.content ?? "";
      return { mood: "neutral", confidence: 0.9 };
    });

    try {
      await assessMood(
        moodContext({
          utterances: [
            { speaker: "student", text: "first hidden turn" },
            { speaker: "student", text: "How long has this been going on?" },
            { speaker: "patient", text: "Since this morning." },
            { speaker: "student", text: "Does it spread anywhere?" },
            { speaker: "patient", text: "Into my left arm." },
            { speaker: "student", text: "Any shortness of breath?" },
            { speaker: "patient", text: "Yes, a little." },
            { speaker: "student", text: "I am afraid this could be a heart attack." },
          ],
        }),
      );

      expect(payload).toContain("heart attack");
      expect(payload).toContain("short answers");
      // Only the last six lines and never the record's hidden facts.
      expect(payload).not.toContain("first hidden turn");
      expect(payload).not.toContain("acute myocardial infarction");
      expect(payload).not.toContain("pain radiates to the left arm");
      expect(payload).not.toContain("checklist");
      expect(payload).not.toContain("previousMood");
      // Groq only accepts a JSON response when the prompt names JSON, and the
      // schema needs both keys named or the model invents its own.
      expect(instructions).toContain("JSON");
      expect(instructions).toContain("mood");
      expect(instructions).toContain("confidence");
      expect(instructions).toContain("hurt");
    } finally {
      unregister();
    }
  });

  it("retries the LLM once when its answer does not match the schema", async () => {
    useLlmOnly();
    let calls = 0;
    const unregister = registerMockHandler("mood", () => {
      calls += 1;

      return calls === 1
        ? { expression: "relieved", confidence: 0.9 }
        : { mood: "relieved", confidence: 0.9 };
    });

    try {
      await expect(assessMood(moodContext())).resolves.toBe("relieved");
      expect(calls).toBe(2);
    } finally {
      unregister();
    }
  });

  it("applies the mood threshold to the LLM confidence", async () => {
    useLlmOnly();
    const unregister = registerMockHandler("mood", () => ({
      mood: "scared",
      confidence: 0.4,
    }));

    try {
      const assessment = await assessMoodDetailed(moodContext({ previousMood: "worried" }));

      expect(assessment).toMatchObject({
        mood: "worried",
        provider: "llm",
        rawChoice: "scared",
        score: 0.4,
        outcome: "kept_low_confidence",
      });
    } finally {
      unregister();
    }
  });
});
