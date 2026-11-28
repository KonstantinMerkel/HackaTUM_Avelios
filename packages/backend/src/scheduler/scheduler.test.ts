import {
  FeedbackSchema,
  createDefaultSchedulerState,
  type ChecklistItem,
  type Complexity,
  type DiagnosisMatch,
  type Feedback,
  type MetricKey,
  type NewMedicalRecord,
  type NewPersona,
} from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db/client.js";
import {
  feedback as feedbackTable,
  personas,
  records,
  sessions,
  studentProfile,
  utterances,
} from "../db/schema.js";
import { SessionError } from "../session/errors.js";
import { TEST_PERSONA_ID } from "../import/index.js";
import {
  getSchedulerSummary,
  getStudentProfile,
  selectPair,
  updateProfileAfterFeedback,
} from "./index.js";

const DEFAULT_SCORES: Record<MetricKey, number | null> = {
  conversationBalance: null,
  empathy: 70,
  goalDirectedness: 70,
  layComprehensibility: 70,
  timeEffectiveness: 70,
};

function recordValues(options: {
  topics: string[];
  complexity?: Complexity;
  categories?: string[];
}): NewMedicalRecord {
  const categories = options.categories ?? ["current complaint", "medication", "allergies"];
  const checklist: ChecklistItem[] = categories.map((category, index) => ({
    id: `item-${index}`,
    category,
    finding: `finding ${index}`,
  }));

  return {
    source: "scheduler-test",
    age: 50,
    sex: "female",
    chiefComplaint: "test complaint",
    historyOfPresentIllness: "test history",
    preExistingConditions: [],
    medication: [],
    allergies: [],
    familyHistory: [],
    socialHistory: [],
    diagnosis: "test diagnosis",
    topics: options.topics,
    complexity: options.complexity ?? "medium",
    expectedDurationMinutes: 12,
    hardLimitMinutes: 18,
    briefing: "test briefing",
    checklist,
  };
}

function personaValues(overrides: Partial<NewPersona> = {}): NewPersona {
  return {
    personalityTraits: ["anxious"],
    baselineEmotion: "worried",
    talkativeness: "medium",
    healthLiteracy: "low",
    speechStyle: "short answers",
    concerns: ["fear of a serious illness"],
    ...overrides,
  };
}

function seedRecord(
  id: string,
  options: { topics: string[]; complexity?: Complexity; categories?: string[] },
): void {
  db.insert(records)
    .values({ id, contentHash: `hash-${id}`, ...recordValues(options) })
    .run();
}

function seedPersona(id: string, overrides: Partial<NewPersona> = {}): void {
  db.insert(personas)
    .values({ id, contentHash: `hash-${id}`, ...personaValues(overrides) })
    .run();
}

function addSession(id: string, recordId: string, personaId: string): void {
  const now = Date.now();

  db.insert(sessions)
    .values({
      id,
      recordId,
      personaId,
      patientName: "Test Patient",
      voice: "female-middle",
      concernsAttachment: "test concerns",
      mode: "text",
      status: "ended",
      startedAt: now,
      endedAt: now,
      hardLimitMinutes: 18,
      endReason: "student",
    })
    .run();
}

function buildFeedback(
  sessionId: string,
  options: {
    scores?: Partial<Record<MetricKey, number | null>>;
    checklist?: { category: string; covered: boolean }[];
    diagnosis?: { match: DiagnosisMatch } | null;
  } = {},
): Feedback {
  const scores = { ...DEFAULT_SCORES, ...options.scores };
  const checklist = (options.checklist ?? []).map((item, index) => ({
    itemId: `item-${index}`,
    source: "case" as const,
    category: item.category,
    finding: `finding ${index}`,
    covered: item.covered,
    coveredAtUtteranceId: null,
  }));
  return FeedbackSchema.parse({
    sessionId,
    metrics: [
      {
        key: "conversationBalance",
        score: scores.conversationBalance,
        summary: "",
        details: {
          studentSpeakingMs: 0,
          patientSpeakingMs: 0,
          studentSharePercent: 0,
          interruptionCount: 0,
          longestStudentMonologueMs: 0,
        },
      },
      {
        key: "empathy",
        score: scores.empathy,
        summary: "",
        details: { opportunities: 0, addressed: 0, missedOpportunityUtteranceIds: [] },
      },
      {
        key: "goalDirectedness",
        score: scores.goalDirectedness,
        summary: "",
        details: {
          questionsAsked: 0,
          relevantQuestions: 0,
          redundantQuestionUtteranceIds: [],
          structureScore: null,
        },
      },
      {
        key: "layComprehensibility",
        score: scores.layComprehensibility,
        summary: "",
        details: { jargonTerms: [], averageSentenceWords: 0, readabilityScore: null },
      },
      {
        key: "timeEffectiveness",
        score: scores.timeEffectiveness,
        summary: "",
        details: {
          actualDurationMs: 0,
          expectedDurationMs: 600_000,
          hardLimitMs: 1_080_000,
          verdict: "within_expected",
        },
      },
    ],
    wentWell: [],
    lacking: [],
    forgotten: [],
    diagnosis: options.diagnosis
      ? {
          suspected: "student answer",
          actual: "test diagnosis",
          match: options.diagnosis.match,
          explanation: "test",
        }
      : null,
    fulfillment: [],
    markers: [],
    checklist,
    durationMs: 0,
  });
}

function applyFeedback(
  sessionId: string,
  recordId: string,
  personaId: string,
  options: Parameters<typeof buildFeedback>[1] = {},
): Feedback {
  addSession(sessionId, recordId, personaId);
  const value = buildFeedback(sessionId, options);
  updateProfileAfterFeedback(value);
  return value;
}

function seededRng(seed: number): () => number {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

beforeEach(() => {
  db.delete(utterances).run();
  db.delete(feedbackTable).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
  db.delete(studentProfile).run();
});

describe("getStudentProfile", () => {
  it("creates the single local profile with default scheduler state", () => {
    const profile = getStudentProfile();

    expect(profile.id).toBe("local");
    expect(profile.schedulerState.sessionCount).toBe(0);
    expect(profile.schedulerState.patterns).toEqual({});
    expect(profile.schedulerState.processedSessionIds).toEqual([]);
    expect(getStudentProfile().id).toBe("local");
  });

  it("drops a legacy time-management skill from persisted state", () => {
    const state = createDefaultSchedulerState();
    state.patterns["skill:timeManagement"] = {
      kind: "skill",
      strength: 30,
      ease: 1.5,
      interval: 2,
      dueAt: 3,
      lastScore: 30,
      reviewCount: 2,
    };
    state.metricAverages.timeManagement = 30;
    db.insert(studentProfile)
      .values({ id: "local", schedulerState: state, updatedAt: Date.now() })
      .run();

    const profile = getStudentProfile();

    expect(profile.schedulerState.patterns).not.toHaveProperty("skill:timeManagement");
    expect(profile.schedulerState.metricAverages).not.toHaveProperty("timeManagement");
  });
});

describe("selectPair", () => {
  it("draws only from the allowed records when the pool is scoped", () => {
    seedRecord("record-1", { topics: ["cardiology"] });
    seedRecord("record-2", { topics: ["pulmonology"] });
    seedRecord("record-3", { topics: ["neurology"] });
    seedPersona("persona-1");
    seedPersona("persona-2");

    const allowed = new Set(["record-2", "record-3"]);

    for (let index = 0; index < 4; index += 1) {
      const pair = selectPair(getStudentProfile(), Math.random, allowed);

      expect(allowed.has(pair.recordId)).toBe(true);
      addSession(`session-${index}`, pair.recordId, pair.personaId);
    }

    // The scoped pool is exhausted while record-1 is still unplayed.
    const error = (() => {
      try {
        selectPair(getStudentProfile(), Math.random, allowed);
        return null;
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(SessionError);
    expect((error as SessionError).code).toBe("no_pair");
    expect((error as SessionError).message).toContain("patient set");

    // Unscoped selection still has record-1 available.
    expect(selectPair(getStudentProfile()).recordId).toBe("record-1");
  });

  it("throws the scoped no-pair error when the allowlist matches no record", () => {
    seedRecord("record-1", { topics: ["cardiology"] });
    seedPersona("persona-1");

    expect(() => selectPair(getStudentProfile(), Math.random, new Set(["missing"]))).toThrow(
      SessionError,
    );
  });

  it("never repeats a pair and throws the no-pair error when exhausted", () => {
    seedRecord("record-1", { topics: ["cardiology"] });
    seedRecord("record-2", { topics: ["pulmonology"] });
    seedPersona("persona-1");
    seedPersona("persona-2");

    const seen = new Set<string>();

    for (let index = 0; index < 4; index += 1) {
      const pair = selectPair(getStudentProfile());
      const key = `${pair.recordId}::${pair.personaId}`;

      expect(seen.has(key)).toBe(false);
      seen.add(key);
      addSession(`session-${index}`, pair.recordId, pair.personaId);
    }

    expect(seen.size).toBe(4);

    const error = (() => {
      try {
        selectPair(getStudentProfile());
        return null;
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(SessionError);
    expect((error as SessionError).code).toBe("no_pair");
    expect((error as SessionError).status).toBe(409);
  });

  it("throws the no-pair error when the database has no candidates", () => {
    expect(() => selectPair(getStudentProfile())).toThrow(SessionError);
  });

  it("picks records covering weak topics disproportionately often", () => {
    seedRecord("weak-record", {
      topics: ["cardiology"],
      categories: ["medication", "allergies"],
    });
    seedRecord("strong-record", {
      topics: ["dermatology"],
      complexity: "low",
      categories: ["family history", "social history"],
    });

    for (let index = 0; index < 12; index += 1) {
      seedPersona(`persona-${index}`);
    }

    applyFeedback("session-poor", "weak-record", "persona-0", {
      scores: { empathy: 20, goalDirectedness: 20, layComprehensibility: 20 },
      checklist: [
        { category: "medication", covered: false },
        { category: "allergies", covered: false },
      ],
      diagnosis: { match: "incorrect" },
    });
    applyFeedback("session-good", "strong-record", "persona-1", {
      scores: {
        empathy: 95,
        goalDirectedness: 95,
        layComprehensibility: 95,
      },
      checklist: [
        { category: "family history", covered: true },
        { category: "social history", covered: true },
      ],
      diagnosis: { match: "correct" },
    });

    const rng = seededRng(42);
    let weakCount = 0;
    let strongCount = 0;

    for (let index = 0; index < 8; index += 1) {
      const pair = selectPair(getStudentProfile(), rng);

      if (pair.recordId === "weak-record") {
        weakCount += 1;
      } else {
        strongCount += 1;
      }

      addSession(`pick-${index}`, pair.recordId, pair.personaId);
    }

    expect(weakCount).toBeGreaterThan(strongCount);
  });
});

describe("TEST persona mode", () => {
  it("selects only the serene low-literacy test persona when TEST=1", () => {
    const previous = process.env.TEST;
    process.env.TEST = "1";

    try {
      for (let index = 0; index < 4; index += 1) {
        seedRecord(`record-${index}`, { topics: ["cardiology"] });
      }

      seedPersona("persona-other");

      const recordIds = new Set<string>();

      for (let index = 0; index < 4; index += 1) {
        const pair = selectPair(getStudentProfile(), seededRng(11 + index));

        expect(pair.personaId).toBe(TEST_PERSONA_ID);
        recordIds.add(pair.recordId);
        addSession(`test-session-${index}`, pair.recordId, pair.personaId);
      }

      expect(recordIds.size).toBe(4);

      // Every record was played; test mode draws a played pair again.
      const repeat = selectPair(getStudentProfile(), seededRng(99));
      expect(repeat.personaId).toBe(TEST_PERSONA_ID);
      expect(recordIds.has(repeat.recordId)).toBe(true);

      const stored = db.select().from(personas).all().find((row) => row.id === TEST_PERSONA_ID);
      expect(stored?.baselineEmotion).toBe("serene");
      expect(stored?.healthLiteracy).toBe("low");
    } finally {
      if (previous === undefined) {
        delete process.env.TEST;
      } else {
        process.env.TEST = previous;
      }
    }
  });
});

describe("updateProfileAfterFeedback", () => {
  it("shortens intervals after poor scores and lengthens them after good ones", () => {
    seedRecord("record-1", { topics: ["cardiology"] });

    for (let index = 0; index < 6; index += 1) {
      seedPersona(`persona-${index}`);
    }

    const empathyInterval = (): { interval: number; dueAt: number } => {
      const item = getStudentProfile().schedulerState.patterns["skill:empathy"];
      expect(item).toBeDefined();
      return { interval: item?.interval ?? 0, dueAt: item?.dueAt ?? 0 };
    };

    applyFeedback("session-1", "record-1", "persona-0", { scores: { empathy: 20 } });
    const afterPoor = empathyInterval();
    expect(afterPoor.interval).toBe(1);

    applyFeedback("session-2", "record-1", "persona-1", { scores: { empathy: 95 } });
    const afterGood = empathyInterval();
    expect(afterGood.interval).toBeGreaterThan(afterPoor.interval);

    applyFeedback("session-3", "record-1", "persona-2", { scores: { empathy: 95 } });
    const afterMoreGood = empathyInterval();
    expect(afterMoreGood.interval).toBeGreaterThan(afterGood.interval);

    applyFeedback("session-4", "record-1", "persona-3", { scores: { empathy: 15 } });
    const afterRelapse = empathyInterval();
    expect(afterRelapse.interval).toBeLessThan(afterMoreGood.interval);
    expect(afterRelapse.interval).toBe(1);

    applyFeedback("session-5", "record-1", "persona-4", { scores: { empathy: 90 } });
    const afterRecovery = empathyInterval();
    expect(afterRecovery.interval).toBeGreaterThan(afterRelapse.interval);
    expect(afterRecovery.dueAt).toBeGreaterThan(afterRelapse.dueAt);
  });

  it("is idempotent per session id", () => {
    seedRecord("record-1", { topics: ["cardiology"] });
    seedPersona("persona-1");

    const value = applyFeedback("session-1", "record-1", "persona-1", {
      scores: { empathy: 40 },
      checklist: [{ category: "medication", covered: false }],
    });
    const first = getStudentProfile();
    const second = updateProfileAfterFeedback(value);

    expect(second.schedulerState).toEqual(first.schedulerState);
    expect(first.schedulerState.sessionCount).toBe(1);
    expect(first.schedulerState.processedSessionIds).toEqual(["session-1"]);
    expect(first.schedulerState.patterns["skill:empathy"]?.reviewCount).toBe(1);
  });

  it("updates skills, categories and topics from the feedback", () => {
    seedRecord("record-1", { topics: ["cardiology", "acute chest pain"] });
    seedPersona("persona-1");

    applyFeedback("session-1", "record-1", "persona-1", {
      scores: { empathy: 30, layComprehensibility: 80 },
      checklist: [
        { category: "medication", covered: false },
        { category: "allergies", covered: true },
      ],
      diagnosis: { match: "partial" },
    });

    const state = getStudentProfile().schedulerState;

    expect(state.patterns["skill:empathy"]?.lastScore).toBe(30);
    expect(state.patterns["skill:layComprehensibility"]?.lastScore).toBe(80);
    expect(state.patterns["skill:timeEffectiveness"]?.lastScore).toBe(70);
    expect(state.patterns["category:medication"]?.lastScore).toBe(0);
    expect(state.patterns["category:allergies"]?.lastScore).toBe(100);
    // Topics take the clinical score: coverage 1/2 = 50 (30%), partial diagnosis
    // = 50 (15%), no next steps = 0 (15%) -> (15 + 7.5 + 0) / 0.6 = 37.5.
    expect(state.patterns["topic:cardiology"]?.lastScore).toBe(37.5);
    expect(state.patterns["topic:acute chest pain"]?.lastScore).toBe(37.5);
    expect(state.missedCategoryCounts.medication).toBe(1);
    expect(state.seenPairs).toEqual([{ recordId: "record-1", personaId: "persona-1" }]);
    expect(state.lastFeedbackAt).not.toBeNull();
  });
});

describe("topic scores from the diagnosis", () => {
  it("scores a missing diagnosis exactly like an incorrect one", () => {
    seedRecord("record-a", { topics: ["topic-missing"] });
    seedRecord("record-b", { topics: ["topic-incorrect"] });
    seedPersona("persona-1");
    const checklist = [
      { category: "medication", covered: true },
      { category: "allergies", covered: true },
    ];

    applyFeedback("session-a", "record-a", "persona-1", { checklist, diagnosis: null });
    applyFeedback("session-b", "record-b", "persona-1", { checklist, diagnosis: { match: "incorrect" } });

    const { patterns } = getStudentProfile().schedulerState;
    // Full coverage (100) and diagnosis 0 -> 50 in both cases.
    expect(patterns["topic:topic-missing"]?.lastScore).toBe(50);
    expect(patterns["topic:topic-incorrect"]?.lastScore).toBe(50);
  });
});

describe("getSchedulerSummary", () => {
  it("reports due and weakest patterns without changing the state", () => {
    seedRecord("record-1", { topics: ["cardiology"] });
    seedPersona("persona-1");

    applyFeedback("session-1", "record-1", "persona-1", {
      scores: { empathy: 25 },
      checklist: [{ category: "medication", covered: false }],
    });

    const before = getStudentProfile().schedulerState;
    const summary = getSchedulerSummary();

    expect(summary.sessionCount).toBe(1);
    expect(summary.processedSessions).toBe(1);
    expect(summary.remainingPairs).toBe(0);
    expect(summary.weakestPatterns[0]?.key).toBe("category:medication");
    expect(summary.duePatterns).toHaveLength(0);
    expect(getStudentProfile().schedulerState).toEqual(before);
  });
});
