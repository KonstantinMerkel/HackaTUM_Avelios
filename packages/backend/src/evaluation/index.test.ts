import type { Feedback, MedicalRecord, MetricKey, Persona } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app.js";
import { registerDecisionMockHandler, resetDecider } from "../decision/index.js";
import { db } from "../db/client.js";
import { feedback, personas, records, sessions, utterances } from "../db/schema.js";
import { ensureEvaluationDecisionMock } from "./decision-mock.js";
import { evaluateSession, getFeedback, standardChecklist } from "./index.js";
import { timeEffectivenessScore } from "./metrics.js";
import { gateNurse, type NurseElement } from "./signals.js";

const baseRecord: Omit<MedicalRecord, "id"> = {
  source: "test",
  age: 28,
  sex: "female",
  chiefComplaint: "Chest pain since this morning",
  historyOfPresentIllness: "Sudden crushing chest pain radiating to the left arm.",
  preExistingConditions: ["Hypertension"],
  medication: ["Metoprolol"],
  allergies: ["Penicillin"],
  familyHistory: ["Father had a myocardial infarction at 55"],
  socialHistory: ["Non-smoker", "Wine on weekends"],
  diagnosis: "Myocardial infarction",
  topics: ["acute chest pain", "cardiology"],
  complexity: "medium",
  expectedDurationMinutes: 12,
  hardLimitMinutes: 18,
  briefing: "Emergency department, chest pain.",
  checklist: [
    {
      id: "case:pain-onset",
      category: "current complaint",
      finding: "Chest pain started this morning and is crushing",
    },
    {
      id: "case:radiation",
      category: "current complaint",
      finding: "Pain radiates to the left arm",
    },
    {
      id: "case:smoking",
      category: "social history",
      finding: "Smoking history",
    },
  ],
};

function recordFor(id: string, overrides: Partial<MedicalRecord> = {}): MedicalRecord {
  return { ...baseRecord, id, ...overrides };
}

function insertRecord(record: MedicalRecord): MedicalRecord {
  db.insert(records)
    .values({
      id: record.id,
      contentHash: `hash-${record.id}`,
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
    .run();

  return record;
}

function insertPersona(persona: Persona): Persona {
  db.insert(personas)
    .values({
      id: persona.id,
      contentHash: `hash-${persona.id}`,
      personalityTraits: persona.personalityTraits,
      baselineEmotion: persona.baselineEmotion,
      talkativeness: persona.talkativeness,
      healthLiteracy: persona.healthLiteracy,
      speechStyle: persona.speechStyle,
      concerns: persona.concerns,
    })
    .run();

  return persona;
}

interface SessionSeed {
  id: string;
  recordId: string;
  personaId: string;
  mode?: "text" | "voice";
  status?: "active" | "ended";
  startedAt?: number;
  endedAt?: number | null;
  suspectedDiagnosis?: string | null;
  nextSteps?: string | null;
  endReason?: "student" | "time_limit";
}

function insertSession(seed: SessionSeed): void {
  db.insert(sessions)
    .values({
      id: seed.id,
      recordId: seed.recordId,
      personaId: seed.personaId,
      patientName: "Anna Weber",
      voice: "female-1",
      concernsAttachment: "Worried the chest pain is a heart attack.",
      mode: seed.mode ?? "text",
      status: seed.status ?? "ended",
      startedAt: seed.startedAt ?? 1_000_000,
      endedAt: seed.endedAt ?? 1_600_000,
      hardLimitMinutes: 18,
      suspectedDiagnosis: seed.suspectedDiagnosis ?? null,
      nextSteps: seed.nextSteps ?? null,
      endReason:
        seed.endReason ?? ((seed.status ?? "ended") === "ended" ? "student" : null),
    })
    .run();
}

interface UtteranceSeed {
  id: string;
  speaker: "student" | "patient";
  text: string;
  startMs: number;
  endMs: number;
}

function insertUtterances(sessionId: string, seeds: UtteranceSeed[]): void {
  db.insert(utterances)
    .values(seeds.map((seed) => ({ ...seed, sessionId })))
    .run();
}

/** Alternating student question and patient answer, one exchange per message. */
function exchange(messages: string[], patientText = "I am not sure, doctor."): UtteranceSeed[] {
  return messages.flatMap((text, index) => [
    {
      id: `s${index}`,
      speaker: "student" as const,
      text,
      startMs: index * 8000,
      endMs: index * 8000 + 4000,
    },
    {
      id: `p${index}`,
      speaker: "patient" as const,
      text: patientText,
      startMs: index * 8000 + 4500,
      endMs: index * 8000 + 7000,
    },
  ]);
}

const NO_EMOTION_MESSAGES = [
  "Do you have any allergies?",
  "What medication do you take?",
  "Is there any family history of heart problems?",
  "Do you smoke or drink alcohol?",
  "When did the pain start?",
];

const CONTROL_LINES: [UtteranceSeed["speaker"], string][] = [
  ["student", "Hello, what brings you in today?"],
  ["patient", "I have had crushing chest pain since this morning."],
  ["student", "That sounds frightening. Can you tell me when the pain started?"],
  ["patient", "It started this morning."],
  ["student", "Is the pain crushing and does it spread to your left arm?"],
  ["patient", "Yes, it goes into my left arm."],
  ["student", "Do you have any allergies?"],
  ["patient", "Penicillin gives me a rash."],
  ["student", "What medication do you take?"],
  ["patient", "Metoprolol, one tablet a day."],
  ["student", "Is there any family history of heart problems?"],
  ["patient", "My father had a heart attack at 55."],
  ["student", "Do you smoke or drink alcohol?"],
  ["patient", "I do not smoke and only wine on weekends."],
  ["patient", "I am really scared that this is a heart attack."],
  ["student", "I understand. That must be frightening. We will take this step by step."],
  ["patient", "Thank you, that helps."],
  ["student", "Do you take the contraceptive pill, and when was your last period?"],
  ["patient", "I take the pill and my last period was two weeks ago."],
  ["student", "Thank you. I will explain everything in plain words."],
  ["patient", "Okay, thank you."],
];

function metric(feedbackValue: Feedback, key: MetricKey) {
  return feedbackValue.metrics.find((entry) => entry.key === key);
}

beforeEach(() => {
  db.delete(feedback).run();
  db.delete(utterances).run();
  db.delete(sessions).run();
  db.delete(personas).run();
  db.delete(records).run();
});

describe("standardChecklist", () => {
  it("includes everyone items for a male patient", () => {
    const items = standardChecklist(
      recordFor("r-male", { sex: "male", age: 40, checklist: [] }),
    );

    expect(items.map((item) => item.id)).toEqual([
      "standard:allergies",
      "standard:medication",
      "standard:pre-existing-conditions",
      "standard:family-history",
      "standard:smoking",
      "standard:alcohol",
    ]);
  });

  it("adds contraceptive and pregnancy items for a female patient of childbearing age", () => {
    const items = standardChecklist(recordFor("r-female", { sex: "female", age: 28 }));

    expect(items.map((item) => item.id)).toContain("standard:contraceptive-pill");
    expect(items.map((item) => item.id)).toContain("standard:possible-pregnancy");
  });

  it("omits childbearing items outside the age window", () => {
    const older = standardChecklist(recordFor("r-older", { sex: "female", age: 60 }));
    const child = standardChecklist(recordFor("r-child", { sex: "female", age: 12 }));

    expect(older.map((item) => item.id)).not.toContain("standard:contraceptive-pill");
    expect(child.map((item) => item.id)).not.toContain("standard:possible-pregnancy");
  });

  it("skips standard items duplicated by a case item of the same category", () => {
    const record = recordFor("r-dedup", {
      checklist: [
        { id: "case:a", category: "allergies", finding: "Allergy to penicillin" },
        { id: "case:m", category: "medication", finding: "Current medication and adherence" },
        { id: "case:f", category: "family history", finding: "Family history of heart disease" },
        { id: "case:s", category: "social history", finding: "Smoking and alcohol" },
      ],
    });

    expect(standardChecklist(record).map((item) => item.id)).toEqual([
      "standard:pre-existing-conditions",
      "standard:contraceptive-pill",
      "standard:possible-pregnancy",
    ]);
  });
});

describe("evaluateSession in text mode", () => {
  it("scores the transcript, lists forgotten questions and reports jargon", async () => {
    insertRecord(recordFor("record-text"));
    insertPersona({
      id: "persona-text",
      personalityTraits: ["anxious"],
      baselineEmotion: "worried",
      talkativeness: "medium",
      healthLiteracy: "low",
      speechStyle: "short answers",
      concerns: ["fear of dying", "worried about her heart"],
    });
    insertSession({ id: "session-text", recordId: "record-text", personaId: "persona-text" });
    insertUtterances("session-text", [
      { id: "u1", speaker: "student", text: "Hello, what brings you in today?", startMs: 0, endMs: 4000 },
      {
        id: "u2",
        speaker: "patient",
        text: "I have crushing chest pain since this morning.",
        startMs: 5000,
        endMs: 9000,
      },
      { id: "u3", speaker: "student", text: "Does the pain spread anywhere?", startMs: 10000, endMs: 14000 },
      { id: "u4", speaker: "patient", text: "Yes, it goes into my left arm.", startMs: 15000, endMs: 19000 },
      { id: "u5", speaker: "student", text: "Do you have any allergies?", startMs: 20000, endMs: 24000 },
      {
        id: "u6",
        speaker: "patient",
        text: "Penicillin gives me a rash.",
        startMs: 25000,
        endMs: 29000,
      },
      {
        id: "u7",
        speaker: "student",
        text: "Has your father had any heart problems?",
        startMs: 30000,
        endMs: 34000,
      },
      {
        id: "u8",
        speaker: "patient",
        text: "He had a heart attack at 55.",
        startMs: 35000,
        endMs: 39000,
      },
      {
        id: "u9",
        speaker: "patient",
        text: "I am really scared about this.",
        startMs: 40000,
        endMs: 44000,
      },
      {
        id: "u10",
        speaker: "student",
        text: "I understand, that must be frightening. Let's take it step by step.",
        startMs: 45000,
        endMs: 50000,
      },
      {
        id: "u11",
        speaker: "patient",
        text: "I am worried I will not survive this.",
        startMs: 51000,
        endMs: 55000,
      },
      {
        id: "u12",
        speaker: "student",
        text: "Any dyspnoea when you lie flat?",
        startMs: 56000,
        endMs: 60000,
      },
    ]);

    const value = await evaluateSession("session-text");

    expect(value.forgotten).toContain("Contraceptive pill not asked");
    expect(value.forgotten).toContain("Possible pregnancy or last menstrual period not asked");
    expect(value.forgotten).toContain("Current medication not asked");
    expect(value.forgotten).toContain("Alcohol use not asked");
    expect(value.forgotten).toContain("Not asked: Smoking history");

    const allergies = value.checklist.find((item) => item.itemId === "standard:allergies");
    expect(allergies?.covered).toBe(true);
    expect(allergies?.coveredAtUtteranceId).toBe("u5");

    const balance = metric(value, "conversationBalance");
    expect(balance?.score).toBeNull();

    const empathy = metric(value, "empathy");
    if (empathy?.key !== "empathy") {
      throw new Error("empathy metric missing");
    }
    expect(empathy.details.opportunities).toBeGreaterThanOrEqual(2);
    expect(empathy.details.addressed).toBeGreaterThanOrEqual(1);
    expect(empathy.details.missedOpportunityUtteranceIds).toContain("u11");
    expect(empathy.details.missedOpportunityUtteranceIds).not.toContain("u10");

    const lay = metric(value, "layComprehensibility");
    if (lay?.key !== "layComprehensibility") {
      throw new Error("lay metric missing");
    }
    expect(lay.details.jargonTerms).toContainEqual({
      term: "dyspnoea",
      plainAlternative: "shortness of breath",
    });

    expect(value.fulfillment.length).toBeGreaterThan(0);
    for (let index = 1; index < value.fulfillment.length; index += 1) {
      const previous = value.fulfillment[index - 1];
      const current = value.fulfillment[index];

      if (!previous || !current) {
        throw new Error("missing fulfillment point");
      }

      expect(current.percent).toBeGreaterThanOrEqual(previous.percent);
      expect(current.tMs).toBeGreaterThanOrEqual(previous.tMs);
    }

    expect(value.fulfillment.at(-1)?.percent).toBeLessThan(100);
    expect(value.durationMs).toBe(600_000);
    expect(value.markers.some((marker) => marker.metric === "empathy" && marker.kind === "positive")).toBe(
      true,
    );
    expect(value.markers.some((marker) => marker.metric === "layComprehensibility")).toBe(true);
  });

  it("is idempotent and serves feedback through the route", async () => {
    insertRecord(recordFor("record-repeat"));
    insertPersona({
      id: "persona-repeat",
      personalityTraits: ["calm"],
      baselineEmotion: "calm",
      talkativeness: "low",
      healthLiteracy: "medium",
      speechStyle: "short answers",
      concerns: [],
    });
    insertSession({ id: "session-repeat", recordId: "record-repeat", personaId: "persona-repeat" });
    insertUtterances("session-repeat", [
      { id: "r1", speaker: "student", text: "Do you have any allergies?", startMs: 0, endMs: 3000 },
      { id: "r2", speaker: "patient", text: "No, none.", startMs: 4000, endMs: 6000 },
    ]);

    const first = await evaluateSession("session-repeat");
    const second = await evaluateSession("session-repeat");

    expect(second).toEqual(first);
    expect(db.select().from(feedback).all()).toHaveLength(1);

    const response = await app.request("/api/sessions/session-repeat/feedback");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ sessionId: "session-repeat" });
  });

  it("refuses to score an active session through the route", async () => {
    insertRecord(recordFor("record-active"));
    insertPersona({
      id: "persona-active",
      personalityTraits: ["calm"],
      baselineEmotion: "calm",
      talkativeness: "low",
      healthLiteracy: "medium",
      speechStyle: "short answers",
      concerns: [],
    });
    insertSession({
      id: "session-active",
      recordId: "record-active",
      personaId: "persona-active",
      status: "active",
      endedAt: null,
    });

    const response = await app.request("/api/sessions/session-active/feedback");
    expect(response.status).toBe(409);

    const missing = await app.request("/api/sessions/does-not-exist/feedback");
    expect(missing.status).toBe(404);
  });

  it("compares the suspected diagnosis with the case diagnosis", async () => {
    insertRecord(recordFor("record-diagnosis"));
    insertPersona({
      id: "persona-diagnosis",
      personalityTraits: ["calm"],
      baselineEmotion: "calm",
      talkativeness: "medium",
      healthLiteracy: "medium",
      speechStyle: "normal",
      concerns: [],
    });
    insertSession({
      id: "session-diagnosis",
      recordId: "record-diagnosis",
      personaId: "persona-diagnosis",
      suspectedDiagnosis: "heart attack",
    });
    insertUtterances("session-diagnosis", [
      { id: "d1", speaker: "student", text: "What brings you in?", startMs: 0, endMs: 3000 },
      { id: "d2", speaker: "patient", text: "Chest pain.", startMs: 4000, endMs: 6000 },
    ]);

    const value = await evaluateSession("session-diagnosis");

    expect(value.diagnosis).not.toBeNull();
    expect(value.diagnosis?.match).toBe("correct");
    expect(value.diagnosis?.actual).toBe("Myocardial infarction");
    expect(value.diagnosis?.suspected).toBe("heart attack");
  });
});

describe("evaluateSession in voice mode", () => {
  it("computes conversation balance from utterance timings", async () => {
    insertRecord(
      recordFor("record-voice", {
        sex: "male",
        age: 45,
        complexity: "low",
        expectedDurationMinutes: 8,
        hardLimitMinutes: 12,
        checklist: [{ id: "case:pain", category: "current complaint", finding: "Chest pain" }],
      }),
    );
    insertPersona({
      id: "persona-voice",
      personalityTraits: ["calm"],
      baselineEmotion: "calm",
      talkativeness: "low",
      healthLiteracy: "medium",
      speechStyle: "short answers",
      concerns: [],
    });
    insertSession({
      id: "session-voice",
      recordId: "record-voice",
      personaId: "persona-voice",
      mode: "voice",
      endedAt: 1_480_000,
    });
    insertUtterances("session-voice", [
      { id: "v1", speaker: "student", text: "Tell me about the pain.", startMs: 0, endMs: 35000 },
      { id: "v2", speaker: "patient", text: "It started today.", startMs: 34000, endMs: 40000 },
      { id: "v3", speaker: "student", text: "I see.", startMs: 50000, endMs: 52000 },
    ]);

    const value = await evaluateSession("session-voice");
    const balance = metric(value, "conversationBalance");

    if (balance?.key !== "conversationBalance") {
      throw new Error("balance metric missing");
    }

    expect(balance.score).not.toBeNull();
    expect(balance.details.interruptionCount).toBe(1);
    expect(balance.details.longestStudentMonologueMs).toBe(35000);
    expect(balance.details.studentSharePercent).toBeGreaterThan(80);
  });
});

describe("time effectiveness", () => {
  let counter = 0;
  const enoughTurns = exchange([
    "Do you have any allergies?",
    "What medication do you take?",
    "Is there any family history of heart problems?",
  ]);

  async function scoreTime(options: {
    durationMs: number;
    endReason?: "student" | "time_limit";
    utterances?: UtteranceSeed[];
  }): Promise<Feedback> {
    counter += 1;
    const id = `time-effectiveness-${counter}`;

    insertRecord(recordFor(`record-${id}`));
    insertPersona({
      id: `persona-${id}`,
      personalityTraits: ["calm"],
      baselineEmotion: "calm",
      talkativeness: "medium",
      healthLiteracy: "medium",
      speechStyle: "normal",
      concerns: [],
    });
    insertSession({
      id,
      recordId: `record-${id}`,
      personaId: `persona-${id}`,
      startedAt: 1_000_000,
      endedAt: 1_000_000 + options.durationMs,
      endReason: options.endReason ?? "student",
    });
    insertUtterances(
      id,
      (options.utterances ?? enoughTurns).map((seed) => ({ ...seed, id: `${id}-${seed.id}` })),
    );

    return evaluateSession(id);
  }

  function timeDetails(value: Feedback) {
    const entry = metric(value, "timeEffectiveness");

    if (entry?.key !== "timeEffectiveness") {
      throw new Error("time effectiveness metric missing");
    }

    return entry;
  }

  function expectFormula(value: Feedback): void {
    const { score, details } = timeDetails(value);
    const coverage = (details.coveragePercent ?? 0) / 100;
    const time = Math.max(1, details.actualDurationMs / details.expectedDurationMs);

    expect(details.coveragePercent).toBeDefined();
    expect(Math.abs((score ?? 0) - Math.min(1, coverage / time) * 100)).toBeLessThanOrEqual(1);
  }

  it("scores coverage per normalised time and reports the details", async () => {
    const value = await scoreTime({ durationMs: 600_000 });
    const entry = timeDetails(value);

    expect(entry.details.verdict).toBe("within_expected");
    expect(entry.details.expectedDurationMs).toBe(720_000);
    expect(entry.details.hardLimitMs).toBe(1_080_000);
    expect(entry.details.coveragePercent ?? 0).toBeGreaterThan(0);
    expectFormula(value);
    expect(value.metrics).toHaveLength(5);
    expect(value.markers.some((marker) => marker.metric === "timeEffectiveness")).toBe(false);
  });

  it("treats the exact expected duration as within expected", async () => {
    const value = await scoreTime({ durationMs: 720_000 });

    expect(timeDetails(value).details.verdict).toBe("within_expected");
    expectFormula(value);
  });

  it("scales the score down once the expected duration is exceeded", async () => {
    const onTime = await scoreTime({ durationMs: 720_000 });
    const over = await scoreTime({ durationMs: 1_000_000 });

    expect(timeDetails(over).details.verdict).toBe("over_expected");
    expectFormula(over);
    expect(timeDetails(over).score ?? 0).toBeLessThan(timeDetails(onTime).score ?? 0);
  });

  it("applies the same formula when the hard limit ended the session", async () => {
    const value = await scoreTime({ durationMs: 1_080_000, endReason: "time_limit" });

    expect(timeDetails(value).details.verdict).toBe("time_limit");
    expectFormula(value);
  });

  it("caps the score at 20 with fewer than three substantive turns", async () => {
    const value = await scoreTime({
      durationMs: 600_000,
      utterances: exchange(["hi"], "Hello."),
    });

    expect(timeDetails(value).score).toBeLessThanOrEqual(20);
    expect(timeDetails(value).details.verdict).toBe("within_expected");
  });
});

describe("timeEffectivenessScore", () => {
  const expected = 720_000;

  it("is 100 for full coverage at the expected duration", () => {
    expect(timeEffectivenessScore(1, expected, expected)).toBe(100);
  });

  it("scores the coverage reached when ending early", () => {
    expect(timeEffectivenessScore(0.2, 60_000, expected)).toBe(20);
    expect(timeEffectivenessScore(1, 60_000, expected)).toBe(100);
  });

  it("divides coverage by the overrun factor", () => {
    expect(timeEffectivenessScore(1, expected * 2, expected)).toBe(50);
    expect(timeEffectivenessScore(1, expected * 1.5, expected)).toBe(67);
    expect(timeEffectivenessScore(0.6, expected * 1.5, expected)).toBe(40);
  });

  it("is 0 without coverage", () => {
    expect(timeEffectivenessScore(0, expected, expected)).toBe(0);
  });
});

describe("evidence-based scoring", () => {
  interface Scenario {
    id: string;
    utterances: UtteranceSeed[];
    startedAt?: number;
    endedAt?: number;
    concerns?: string[];
    record?: Partial<MedicalRecord>;
  }

  async function scoreScenario(scenario: Scenario): Promise<Feedback> {
    insertRecord(recordFor(`record-${scenario.id}`, scenario.record));
    insertPersona({
      id: `persona-${scenario.id}`,
      personalityTraits: ["calm"],
      baselineEmotion: "worried",
      talkativeness: "medium",
      healthLiteracy: "medium",
      speechStyle: "normal",
      concerns: scenario.concerns ?? [],
    });
    insertSession({
      id: scenario.id,
      recordId: `record-${scenario.id}`,
      personaId: `persona-${scenario.id}`,
      startedAt: scenario.startedAt ?? 1_000_000,
      endedAt: scenario.endedAt ?? 1_020_000,
    });
    insertUtterances(scenario.id, scenario.utterances);
    return evaluateSession(scenario.id);
  }

  function expectBelow(value: Feedback, key: MetricKey, threshold: number): void {
    const entry = metric(value, key);

    if (!entry || entry.score === null) {
      throw new Error(`${key} score missing`);
    }

    expect(entry.score).toBeLessThanOrEqual(threshold);
  }

  it("penalises a rude and dismissive conversation", async () => {
    const value = await scoreScenario({
      id: "session-rude",
      utterances: exchange([
        "whatever",
        "stop whining, just answer",
        "I don't care",
        "hurry up",
        "are you done yet",
      ]),
    });

    expectBelow(value, "empathy", 25);
    expectBelow(value, "goalDirectedness", 20);
    expectBelow(value, "layComprehensibility", 50);
    expect(
      value.markers.some(
        (marker) => marker.metric === "empathy" && marker.kind === "negative",
      ),
    ).toBe(true);
  });

  it("penalises nonsense and off-topic questions", async () => {
    const value = await scoreScenario({
      id: "session-nonsense",
      utterances: exchange([
        "what is your favourite pizza",
        "asdf",
        "do you like cats",
        "what colour is the moon",
        "banana helicopter",
      ]),
    });

    expectBelow(value, "empathy", 50);
    expectBelow(value, "goalDirectedness", 20);
    expectBelow(value, "layComprehensibility", 60);
  });

  it("caps every skill after a single message", async () => {
    const value = await scoreScenario({
      id: "session-single",
      utterances: exchange(["hi"], "Hello."),
    });

    // No emotion and no conduct flags: empathy is not scored at all.
    expect(metric(value, "empathy")?.score).toBeNull();
    expectBelow(value, "goalDirectedness", 40);
    expectBelow(value, "layComprehensibility", 40);
  });

  it("leaves empathy unscored, and out of the average, when the patient shows no emotion", async () => {
    const value = await scoreScenario({
      id: "session-no-emotion",
      concerns: [],
      utterances: exchange(NO_EMOTION_MESSAGES),
    });
    const scored = value.metrics.flatMap((entry) => (entry.score === null ? [] : [entry.score]));

    expect(metric(value, "empathy")?.score).toBeNull();
    expect(value.score?.skills).toBeCloseTo(
      scored.reduce((sum, entry) => sum + entry, 0) / scored.length,
      1,
    );
  });

  it("does not read an invitation to speak as rushing", async () => {
    const value = await scoreScenario({
      id: "session-invitation",
      concerns: [],
      utterances: exchange([
        "What brings you here today?",
        "If anything worries you, just tell me so I can help you best.",
        "Do you have any pain in your ear?",
      ]),
    });

    expect(
      value.markers.some((marker) => marker.metric === "empathy" && marker.kind === "negative"),
    ).toBe(false);
    expect(metric(value, "empathy")?.score).toBeNull();
  });

  it("keeps a structured and empathic control conversation high", async () => {
    const value = await scoreScenario({
      id: "session-control",
      concerns: ["fear of a heart attack"],
      endedAt: 1_600_000,
      utterances: CONTROL_LINES.map(([speaker, text], index) => ({
        id: `c${index}`,
        speaker,
        text,
        startMs: index * 25_000,
        endMs: index * 25_000 + 24_000,
      })),
    });

    const empathy = metric(value, "empathy");
    const goal = metric(value, "goalDirectedness");
    const lay = metric(value, "layComprehensibility");

    expect(empathy?.score).toBeGreaterThanOrEqual(70);
    expect(goal?.score).toBeGreaterThanOrEqual(60);
    expect(lay?.score).toBeGreaterThanOrEqual(80);
  });
});

describe("decision-model evaluation", () => {
  interface Scenario {
    id: string;
    utterances: UtteranceSeed[];
    concerns?: string[];
    startedAt?: number;
    endedAt?: number;
    record?: Partial<MedicalRecord>;
    suspectedDiagnosis?: string;
    nextSteps?: string;
  }

  function useLlmEvaluator(): void {
    delete process.env.DECISION_MOCK;
    delete process.env.TYPESAFE_API_KEY;
    resetDecider();
  }

  function useDecisionMock(): void {
    process.env.DECISION_MOCK = "1";
    delete process.env.TYPESAFE_API_KEY;
    resetDecider();
    ensureEvaluationDecisionMock();
  }

  afterEach(() => {
    useLlmEvaluator();
  });

  async function scoreScenario(
    scenario: Scenario,
    variant: "llm" | "jev",
    checkProvider = true,
  ): Promise<Feedback> {
    const id = `${scenario.id}-${variant}`;
    insertRecord(recordFor(`record-${id}`, scenario.record));
    insertPersona({
      id: `persona-${id}`,
      personalityTraits: ["calm"],
      baselineEmotion: "worried",
      talkativeness: "medium",
      healthLiteracy: "medium",
      speechStyle: "normal",
      concerns: scenario.concerns ?? [],
    });
    insertSession({
      id,
      recordId: `record-${id}`,
      personaId: `persona-${id}`,
      startedAt: scenario.startedAt ?? 1_000_000,
      endedAt: scenario.endedAt ?? 1_020_000,
      suspectedDiagnosis: scenario.suspectedDiagnosis ?? null,
      nextSteps: scenario.nextSteps ?? null,
    });
    insertUtterances(
      id,
      scenario.utterances.map((seed) => ({ ...seed, id: `${id}-${seed.id}` })),
    );

    if (variant === "jev") {
      useDecisionMock();
    } else {
      useLlmEvaluator();
    }

    const value = await evaluateSession(id);

    if (checkProvider) {
      expect(value.evaluator).toBe(variant);
    }

    return value;
  }

  function expectBelow(value: Feedback, key: MetricKey, threshold: number): void {
    const entry = metric(value, key);

    if (!entry || entry.score === null) {
      throw new Error(`${key} score missing`);
    }

    expect(entry.score).toBeLessThanOrEqual(threshold);
  }

  async function both(id: string, scenario: Omit<Scenario, "id">): Promise<Feedback[]> {
    return [
      await scoreScenario({ ...scenario, id }, "llm"),
      await scoreScenario({ ...scenario, id }, "jev"),
    ];
  }

  it("penalises a rude and dismissive conversation on both paths", async () => {
    const values = await both("rude-both", {
      utterances: exchange([
        "whatever",
        "stop whining, just answer",
        "I don't care",
        "hurry up",
        "are you done yet",
      ]),
    });

    for (const value of values) {
      expectBelow(value, "empathy", 25);
      expectBelow(value, "goalDirectedness", 20);
      expectBelow(value, "layComprehensibility", 50);
      }
  });

  it("penalises nonsense and off-topic questions on both paths", async () => {
    const values = await both("nonsense-both", {
      utterances: exchange([
        "what is your favourite pizza",
        "asdf",
        "do you like cats",
        "what colour is the moon",
        "banana helicopter",
      ]),
    });

    for (const value of values) {
      expectBelow(value, "empathy", 50);
      expectBelow(value, "goalDirectedness", 20);
      expectBelow(value, "layComprehensibility", 60);
      }
  });

  it("caps every skill after a single message on both paths", async () => {
    const values = await both("single-both", {
      utterances: exchange(["hi"], "Hello."),
    });

    for (const value of values) {
      expect(metric(value, "empathy")?.score).toBeNull();
      expectBelow(value, "goalDirectedness", 40);
      expectBelow(value, "layComprehensibility", 40);
      }
  });

  it("leaves empathy unscored without emotion on both paths", async () => {
    const values = await both("no-emotion-both", {
      concerns: [],
      utterances: exchange(NO_EMOTION_MESSAGES),
    });

    for (const value of values) {
      expect(metric(value, "empathy")?.score).toBeNull();
    }
  });

  it("keeps the control conversation high on both paths", async () => {
    const values = await both("control-both", {
      concerns: ["fear of a heart attack"],
      endedAt: 1_600_000,
      utterances: CONTROL_LINES.map(([speaker, text], index) => ({
        id: `c${index}`,
        speaker,
        text,
        startMs: index * 25_000,
        endMs: index * 25_000 + 24_000,
      })),
    });

    for (const value of values) {
      const empathy = metric(value, "empathy");
      const goal = metric(value, "goalDirectedness");
      const lay = metric(value, "layComprehensibility");

      expect(empathy?.score).toBeGreaterThanOrEqual(70);
      expect(goal?.score).toBeGreaterThanOrEqual(60);
      expect(lay?.score).toBeGreaterThanOrEqual(80);
    }
  });

  it("judges next steps on both paths and scores empty ones as 0", async () => {
    const utterances = exchange(["What brings you in today?", "Since when do you have the pain?"]);

    for (const value of await both("steps-targeted", {
      utterances,
      suspectedDiagnosis: "myocardial infarction",
      nextSteps: "ECG, troponin and chest X-ray",
    })) {
      expect(value.nextSteps).toMatchObject({
        entered: "ECG, troponin and chest X-ray",
        correctness: "correct",
        completeness: "complete",
      });
      expect(value.score?.nextSteps).toBe(100);
    }

    for (const value of await both("steps-shotgun", {
      utterances,
      nextSteps: "ECG, troponin, X-ray, CT, MRI, ultrasound, full blood count, urine test",
    })) {
      // A shotgun list is complete but not correct: half the next-steps value.
      expect(value.nextSteps?.correctness).toBe("incorrect");
      expect(value.score?.nextSteps).toBe(50);
    }

    for (const value of await both("steps-empty", { utterances })) {
      expect(value.nextSteps).toBeNull();
      expect(value.score?.nextSteps).toBe(0);
    }
  });

  it("falls back to the text LLM when the decider throws", async () => {
    useDecisionMock();
    const unregister = registerDecisionMockHandler(() => {
      throw new Error("decision provider is down");
    });

    try {
      const value = await scoreScenario(
        {
          id: "throw-both",
          utterances: exchange([...NO_EMOTION_MESSAGES]),
        },
        "jev",
        false,
      );

      // The throwing handler is newest, so the fallback had to produce this.
      expect(value.evaluator).toBe("llm");
      expect(metric(value, "empathy")?.score).not.toBeUndefined();
      expect(value.trace?.provider).toBe("llm");
      expect(value.trace?.student.length).toBeGreaterThan(0);
      expect(value.trace?.student.every((turn) => turn.raw === undefined)).toBe(true);
    } finally {
      unregister();
    }
  });

  it("credits an empathic reply whose NURSE probability is split across elements", async () => {
    const opening =
      "I've been waiting forever! Nobody takes this seriously and I'm scared I'll need time off work again.";
    const reply =
      "I'm sorry to hear you've been waiting so long; let's try to give you help quickly. Any other joint problems?";
    const unregister = registerDecisionMockHandler((state) => {
      const value = state as { studentTurn?: { text?: string }; patientTurn?: { text?: string } };

      if (value.patientTurn?.text === opening) {
        return { isEmotional: { type: "noul", noul: 0.95 } };
      }

      if (value.studentTurn?.text === reply) {
        return {
          tone: {
            type: "choice",
            choice: "empathic",
            probabilities: { empathic: 0.55, neutral: 0.45, dismissive: 0, rude: 0, irrelevant: 0 },
            confidence: 0.55,
          },
          nurse: {
            type: "choice",
            choice: "respecting",
            probabilities: {
              naming: 0.05,
              understanding: 0,
              respecting: 0.4,
              supporting: 0.35,
              exploring: 0,
              none: 0.2,
            },
            confidence: 0.4,
          },
        };
      }

      return undefined;
    });

    try {
      const value = await scoreScenario(
        {
          id: "nurse-split",
          utterances: [
            { id: "s0", speaker: "student", text: "What brings you here today?", startMs: 0, endMs: 3000 },
            { id: "p0", speaker: "patient", text: opening, startMs: 4000, endMs: 9000 },
            { id: "s1", speaker: "student", text: reply, startMs: 10000, endMs: 15000 },
            { id: "p1", speaker: "patient", text: "No, just this knee.", startMs: 16000, endMs: 18000 },
            { id: "s2", speaker: "student", text: "Do you take any medication?", startMs: 19000, endMs: 21000 },
            { id: "p2", speaker: "patient", text: "Ramipril for blood pressure.", startMs: 22000, endMs: 24000 },
          ],
        },
        "jev",
      );
      const empathy = metric(value, "empathy");

      if (empathy?.key !== "empathy") {
        throw new Error("empathy metric missing");
      }

      expect(empathy.details.missedOpportunityUtteranceIds).not.toContain("nurse-split-jev-p0");
      expect(
        value.markers.some(
          (marker) =>
            marker.metric === "empathy" &&
            marker.kind === "positive" &&
            marker.utteranceId === "nurse-split-jev-s1",
        ),
      ).toBe(true);

      // The stored trace explains the credit: raw split answer and the gated result.
      const turn = value.trace?.student.find((entry) => entry.utteranceId === "nurse-split-jev-s1");
      expect(value.trace?.provider).toBe("jev");
      expect(turn?.nurse).toBe("respecting");
      expect(turn?.respondsToEmotion).toBe(true);
      expect(turn?.raw?.nurse).toMatchObject({ type: "choice", choice: "respecting", confidence: 0.4 });
      expect(
        value.trace?.patient.find((entry) => entry.utteranceId === "nurse-split-jev-p0")?.raw
          ?.isEmotional,
      ).toEqual({ type: "noul", noul: 0.95 });
      expect(getFeedback(value.sessionId)?.trace).toEqual(value.trace);
    } finally {
      unregister();
    }
  });

  it("marks low-confidence coverage and empathy as uncertain without crediting them", async () => {
    const scenario: Scenario = {
      id: "uncertain-both",
      record: {
        checklist: [
          {
            id: "case:pain-onset",
            category: "current complaint",
            finding: "Chest pain started this morning and is crushing",
          },
        ],
      },
      utterances: [
        { id: "s0", speaker: "student", text: "Does the chest hurt?", startMs: 0, endMs: 4000 },
        { id: "p0", speaker: "patient", text: "I am scared.", startMs: 5000, endMs: 8000 },
        {
          id: "s1",
          speaker: "student",
          text: "Will it get better?",
          startMs: 9000,
          endMs: 12000,
        },
        { id: "p1", speaker: "patient", text: "I hope so.", startMs: 13000, endMs: 16000 },
      ],
    };

    const value = await scoreScenario(scenario, "jev");
    const item = value.checklist.find((entry) => entry.itemId === "case:pain-onset");
    const empathy = metric(value, "empathy");

    // A partial keyword match stays below the noul threshold and stays uncovered.
    expect(item?.covered).toBe(false);
    expect(item?.coveredAtUtteranceId).toBeNull();
    expect(value.markers.some((marker) => marker.uncertain === true)).toBe(true);

    if (empathy?.key !== "empathy") {
      throw new Error("empathy metric missing");
    }

    expect(empathy.details.addressed).toBe(0);
    expect(empathy.details.missedOpportunityUtteranceIds).toContain(
      "uncertain-both-jev-p0",
    );
    expect(
      value.markers.some(
        (marker) => marker.metric === "empathy" && marker.uncertain === true,
      ),
    ).toBe(true);
  });
});

describe("gateNurse", () => {
  function answer(
    value: NurseElement,
    probabilities: Partial<Record<NurseElement, number>>,
  ) {
    return { value, confidence: probabilities[value] ?? 0, probabilities };
  }

  it("keeps a confident single element", () => {
    expect(gateNurse(answer("exploring", { exploring: 0.8, none: 0.2 }))).toEqual({
      nurse: "exploring",
      certain: true,
      confidence: 0.8,
    });
  });

  it("credits a reply whose probability is split across several elements", () => {
    // "I'm sorry you waited so long; let's get you help quickly" is respecting and supporting.
    const gated = gateNurse(
      answer("respecting", { respecting: 0.4, supporting: 0.35, none: 0.25 }),
    );

    expect(gated.nurse).toBe("respecting");
    expect(gated.certain).toBe(true);
    expect(gated.confidence).toBeCloseTo(0.75);
  });

  it("stays at none when the responsive mass is below the threshold", () => {
    const gated = gateNurse(
      answer("none", { none: 0.5, exploring: 0.25, supporting: 0.25 }),
    );

    expect(gated).toEqual({ nurse: "none", certain: false, confidence: 0.5 });
  });

  it("does not turn a confident none into a response", () => {
    expect(gateNurse(answer("none", { none: 0.7, supporting: 0.3 })).nurse).toBe("none");
  });

  it("is conservative without an answer", () => {
    expect(gateNurse(undefined)).toEqual({ nurse: "none", certain: false, confidence: 0.5 });
  });
});

describe("getFeedback", () => {
  it("returns undefined before a session is scored", () => {
    expect(getFeedback("unknown-session")).toBeUndefined();
  });
});
