import {
  DASHBOARD_WINDOW_SESSIONS,
  DashboardSchema,
  METRIC_KEYS,
  type ChecklistResult,
  type Feedback,
  type MetricKey,
  type MetricResult,
  type MetricScore,
} from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../app.js";
import { db } from "../db/client.js";
import { feedback, personas, records, sessions, utterances } from "../db/schema.js";
import { buildDashboard } from "./index.js";

const DAY_MS = 86_400_000;
const BASE_STARTED_AT = 1_700_000_000_000;

function insertRecord(id: string, chiefComplaint: string): void {
  db.insert(records)
    .values({
      id,
      contentHash: `hash-${id}`,
      source: "test",
      age: 42,
      sex: "female",
      chiefComplaint,
      historyOfPresentIllness: "Progressive symptoms.",
      preExistingConditions: [],
      medication: [],
      allergies: [],
      familyHistory: [],
      socialHistory: [],
      diagnosis: "test diagnosis",
      topics: ["cardiology"],
      complexity: "low",
      expectedDurationMinutes: 8,
      hardLimitMinutes: 12,
      briefing: `Briefing for ${id}`,
      checklist: [],
    })
    .run();
}

function insertPersona(id: string): void {
  db.insert(personas)
    .values({
      id,
      contentHash: `hash-${id}`,
      personalityTraits: ["anxious"],
      baselineEmotion: "worried",
      talkativeness: "medium",
      healthLiteracy: "medium",
      speechStyle: "short answers",
      concerns: ["worries about work"],
    })
    .run();
}

function insertSession(
  id: string,
  startedAt: number,
  mode: "text" | "voice" = "text",
): void {
  insertRecord(`record-${id}`, `Complaint for ${id}`);
  insertPersona(`persona-${id}`);
  db.insert(sessions)
    .values({
      id,
      recordId: `record-${id}`,
      personaId: `persona-${id}`,
      patientName: "Alex",
      voice: "calm",
      concernsAttachment: "Work worries attached to the complaint.",
      mode,
      status: "ended",
      startedAt,
      endedAt: startedAt + 600_000,
      hardLimitMinutes: 20,
    })
    .run();
}

function metricResult(key: MetricKey, score: MetricScore): MetricResult {
  switch (key) {
    case "conversationBalance":
      return {
        key,
        score,
        summary: "Balance summary",
        details: {
          studentSpeakingMs: 120_000,
          patientSpeakingMs: 180_000,
          studentSharePercent: 40,
          interruptionCount: 1,
          longestStudentMonologueMs: 20_000,
        },
      };
    case "empathy":
      return {
        key,
        score,
        summary: "Empathy summary",
        details: { opportunities: 2, addressed: 1, missedOpportunityUtteranceIds: [] },
      };
    case "goalDirectedness":
      return {
        key,
        score,
        summary: "Goal summary",
        details: {
          questionsAsked: 8,
          relevantQuestions: 6,
          redundantQuestionUtteranceIds: [],
          structureScore: score,
        },
      };
    case "layComprehensibility":
      return {
        key,
        score,
        summary: "Language summary",
        details: { jargonTerms: [], averageSentenceWords: 12, readabilityScore: score },
      };
    case "timeEffectiveness":
      return {
        key,
        score,
        summary: "Time summary",
        details: {
          actualDurationMs: 600_000,
          expectedDurationMs: 720_000,
          hardLimitMs: 1_080_000,
          verdict: "within_expected",
        },
      };
  }
}

function checklistItem(
  id: string,
  category: string,
  covered: boolean,
): ChecklistResult {
  return {
    itemId: id,
    source: "case",
    category,
    finding: `Finding ${id}`,
    covered,
    coveredAtUtteranceId: covered ? `utterance-${id}` : null,
  };
}

function makeFeedback(
  sessionId: string,
  options: {
    scores?: Partial<Record<MetricKey, MetricScore>>;
    checklist?: ChecklistResult[];
    markers?: Feedback["markers"];
    fulfillmentPercents?: number[];
  } = {},
): Feedback {
  const scores = options.scores ?? {};
  const fulfillmentPercents = options.fulfillmentPercents ?? [0, 50];

  return {
    sessionId,
    metrics: METRIC_KEYS.map((key) =>
      metricResult(key, key in scores ? (scores[key] ?? null) : 70),
    ),
    wentWell: [],
    lacking: [],
    forgotten: [],
    diagnosis: null,
    fulfillment: fulfillmentPercents.map((percent, index) => ({
      tMs: index * 60_000,
      percent,
      checklistItemId: `item-${index}`,
      finding: `Finding ${index}`,
    })),
    markers: options.markers ?? [],
    checklist: options.checklist ?? [],
    durationMs: 600_000,
  };
}

function insertFeedback(sessionId: string, result: Feedback): void {
  db.insert(feedback).values({ sessionId, payload: result }).run();
}

function radarAverages(): Record<string, MetricScore> {
  return Object.fromEntries(
    buildDashboard().radar.map((point) => [point.key, point.average]),
  );
}

beforeEach(() => {
  db.delete(feedback).run();
  db.delete(utterances).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
});

describe("buildDashboard", () => {
  it("returns an empty dashboard when there are no sessions", () => {
    const dashboard = buildDashboard();

    expect(dashboard.sessionCount).toBe(0);
    expect(dashboard.windowSize).toBe(DASHBOARD_WINDOW_SESSIONS);
    expect(dashboard.trend).toEqual([]);
    expect(dashboard.mostMissedCategories).toEqual([]);
    expect(dashboard.sessions).toEqual([]);
    expect(dashboard.weakestMetric).toBeNull();
    expect(dashboard.radar).toEqual(METRIC_KEYS.map((key) => ({ key, average: null })));
  });

  it("averages radar scores over voice sessions and orders the trend chronologically", () => {
    insertSession("text", BASE_STARTED_AT, "text");
    insertFeedback(
      "text",
      makeFeedback("text", {
        scores: {
          conversationBalance: 90,
          empathy: 60,
          goalDirectedness: 70,
          layComprehensibility: 50,
        },
        fulfillmentPercents: [0, 40, 60],
        markers: [
          {
            utteranceId: "text-balance",
            metric: "conversationBalance",
            kind: "negative",
            note: "Text mode marker must not be used",
          },
        ],
      }),
    );

    insertSession("voice", BASE_STARTED_AT + DAY_MS, "voice");
    insertFeedback(
      "voice",
      makeFeedback("voice", {
        scores: {
          conversationBalance: 40,
          empathy: 80,
          goalDirectedness: 60,
          layComprehensibility: 70,
        },
        fulfillmentPercents: [0, 30, 80],
        markers: [
          {
            utteranceId: "voice-balance",
            metric: "conversationBalance",
            kind: "negative",
            note: "Interrupted the patient twice",
            uncertain: true,
          },
          {
            utteranceId: "voice-empathy",
            metric: "empathy",
            kind: "negative",
            note: "Missed an emotional cue",
          },
        ],
      }),
    );

    const dashboard = buildDashboard();

    expect(dashboard.sessionCount).toBe(2);
    expect(radarAverages()).toEqual({
      conversationBalance: 40,
      empathy: 70,
      goalDirectedness: 65,
      layComprehensibility: 60,
      timeEffectiveness: 70,
    });

    expect(dashboard.trend.map((point) => point.sessionId)).toEqual(["text", "voice"]);
    expect(dashboard.trend[0]?.scores.conversationBalance).toBeNull();
    expect(dashboard.trend[0]?.scores.empathy).toBe(60);
    expect(dashboard.trend[0]?.fulfillmentPercent).toBe(60);
    expect(dashboard.trend[1]?.scores.conversationBalance).toBe(40);
    expect(dashboard.trend[1]?.fulfillmentPercent).toBe(80);

    expect(dashboard.sessions.map((session) => session.sessionId)).toEqual(["voice", "text"]);
    expect(dashboard.sessions[0]?.diagnosisHiddenTitle).toBe("Complaint for voice");
    // Session score: skills 40%, coverage 30%, diagnosis 30%. Neither session has a
    // checklist (weights renormalise) and neither entered a diagnosis (counts as 0).
    // Unlisted metrics default to 70 (time effectiveness here).
    // voice: (40+80+60+70+70)/5 = 64 -> 64*0.4/0.7 = 36.6
    // text: balance is masked, (60+70+50+70)/4 = 62.5 -> 62.5*0.4/0.7 = 35.7
    expect(dashboard.sessions[0]?.overallScore).toBe(36.6);
    expect(dashboard.sessions[0]?.outcome).toBe("missing");
    expect(dashboard.sessions[1]?.overallScore).toBe(35.7);

    expect(dashboard.weakestMetric).toEqual({
      key: "conversationBalance",
      average: 40,
      markers: [
        {
          sessionId: "voice",
          utteranceId: "voice-balance",
          kind: "negative",
          note: "Interrupted the patient twice",
          uncertain: true,
        },
      ],
    });
  });

  it("reports checklist categories that were missed most often", () => {
    insertSession("first", BASE_STARTED_AT);
    insertFeedback(
      "first",
      makeFeedback("first", {
        checklist: [
          checklistItem("med-1", "medication", true),
          checklistItem("allergy-1", "allergies", true),
          checklistItem("family-1", "family history", false),
        ],
      }),
    );

    insertSession("second", BASE_STARTED_AT + DAY_MS);
    insertFeedback(
      "second",
      makeFeedback("second", {
        checklist: [
          checklistItem("med-2", "medication", false),
          checklistItem("allergy-2", "allergies", true),
          checklistItem("family-2", "family history", false),
        ],
      }),
    );

    expect(buildDashboard().mostMissedCategories).toEqual([
      { category: "family history", coverageRate: 0 },
      { category: "medication", coverageRate: 50 },
    ]);
  });

  it("limits radar and trend aggregates to the newest evaluated sessions", () => {
    for (let index = 0; index < DASHBOARD_WINDOW_SESSIONS + 1; index += 1) {
      const id = `session-${index}`;
      insertSession(id, BASE_STARTED_AT + index * DAY_MS);
      insertFeedback(
        id,
        makeFeedback(id, {
          scores: {
            conversationBalance: 100,
            empathy: index * 10,
            goalDirectedness: 100,
            layComprehensibility: 100,
          },
        }),
      );
    }

    const dashboard = buildDashboard();

    expect(dashboard.sessionCount).toBe(DASHBOARD_WINDOW_SESSIONS + 1);
    expect(dashboard.sessions).toHaveLength(DASHBOARD_WINDOW_SESSIONS + 1);
    expect(dashboard.trend).toHaveLength(DASHBOARD_WINDOW_SESSIONS);
    expect(dashboard.trend[0]?.sessionId).toBe("session-1");
    expect(dashboard.trend.at(-1)?.sessionId).toBe(`session-${DASHBOARD_WINDOW_SESSIONS}`);
    expect(radarAverages().empathy).toBe(55);
    expect(dashboard.weakestMetric?.key).toBe("empathy");
  });

  it("aggregates time effectiveness over all evaluated sessions, not only the window", () => {
    const verdicts: { verdict: "within_expected" | "over_expected" | "time_limit"; score: number }[] =
      [
        ...Array.from({ length: 3 }, () => ({ verdict: "within_expected" as const, score: 100 })),
        ...Array.from({ length: 5 }, () => ({ verdict: "over_expected" as const, score: 40 })),
        ...Array.from({ length: 4 }, () => ({ verdict: "time_limit" as const, score: 0 })),
      ];

    verdicts.forEach((entry, index) => {
      const id = `time-${index}`;
      insertSession(id, BASE_STARTED_AT + index * DAY_MS);
      const value = makeFeedback(id);
      value.metrics = value.metrics.map((metric) =>
        metric.key === "timeEffectiveness"
          ? {
              ...metric,
              score: entry.score,
              details: { ...metric.details, verdict: entry.verdict },
            }
          : metric,
      );
      insertFeedback(id, value);
    });

    const dashboard = buildDashboard();

    expect(dashboard.timeEffectiveness).toEqual({
      averageScore: 42,
      withinExpectedPercent: 25,
      sessionCount: 12,
      verdictCounts: {
        within_expected: 3,
        over_expected: 5,
        time_limit: 4,
      },
    });

    const radarByKey = Object.fromEntries(
      dashboard.radar.map((point) => [point.key, point.average]),
    );
    // The window average is 30; the radar must use the all-sessions aggregate.
    expect(radarByKey.timeEffectiveness).toBe(42);
    expect(dashboard.trend).toHaveLength(DASHBOARD_WINDOW_SESSIONS);
  });

  it("includes ended sessions that have not been evaluated yet", () => {
    insertSession("unscored", BASE_STARTED_AT);

    const dashboard = buildDashboard();

    expect(dashboard.sessionCount).toBe(1);
    expect(dashboard.sessions[0]).toEqual({
      sessionId: "unscored",
      startedAt: BASE_STARTED_AT,
      diagnosisHiddenTitle: "Complaint for unscored",
      overallScore: null,
      outcome: null,
      score: null,
    });
    expect(dashboard.trend).toEqual([]);
  });

  it("reads legacy feedback that still has timeManagement and expectedDurationMs", async () => {
    insertSession("legacy", BASE_STARTED_AT);
    const legacy = {
      ...makeFeedback("legacy", { scores: { empathy: 40 } }),
      expectedDurationMs: 720_000,
    };
    legacy.metrics = [
      ...legacy.metrics,
      {
        key: "timeManagement",
        score: 80,
        summary: "Legacy time score",
        details: {
          actualDurationMs: 600_000,
          expectedDurationMs: 720_000,
          checklistCoveragePercent: 50,
        },
      },
    ] as unknown as Feedback["metrics"];
    insertFeedback("legacy", legacy);

    const dashboard = buildDashboard();

    expect(dashboard.radar.map((point) => point.key)).not.toContain("timeManagement");
    expect(dashboard.trend[0]?.scores).not.toHaveProperty("timeManagement");
    expect(dashboard.weakestMetric?.key).toBe("empathy");

    const feedbackResponse = await app.request("/api/sessions/legacy/feedback");
    expect(feedbackResponse.status).toBe(200);
    const payload = (await feedbackResponse.json()) as Record<string, unknown>;
    expect(payload).not.toHaveProperty("expectedDurationMs");
    expect(JSON.stringify(payload)).not.toContain("timeManagement");

    const dashboardResponse = await app.request("/api/dashboard");
    expect(dashboardResponse.status).toBe(200);
    const dashboardPayload = DashboardSchema.parse(await dashboardResponse.json());
    expect(dashboardPayload.sessions[0]?.sessionId).toBe("legacy");
  });

  it("serves the dashboard through GET /api/dashboard", async () => {
    insertSession("route", BASE_STARTED_AT);
    insertFeedback("route", makeFeedback("route"));

    const response = await app.request("/api/dashboard");

    expect(response.status).toBe(200);
    const payload = DashboardSchema.parse(await response.json());
    expect(payload.sessionCount).toBe(1);
    expect(payload.sessions[0]?.sessionId).toBe("route");
  });
});
