import {
  fillerResult,
  findInvestigation,
  type ChecklistItem,
  type NewMedicalRecord,
  type NewPersona,
} from "@app/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app.js";
import { db } from "../db/client.js";
import {
  feedback,
  personas,
  records,
  sessionInvestigations,
  sessions,
  utterances,
} from "../db/schema.js";
import { evaluateSession } from "../evaluation/index.js";
import { registerMockHandler, resetMockHandlers, type LlmMessage } from "../llm/index.js";
import {
  getMockCalls,
  getMockInstructionUpdates,
  resetRealtime,
  resetRealtimeMock,
} from "../realtime/index.js";
import { SessionError } from "./errors.js";
import {
  endSession,
  getSession,
  getSessionDetail,
  orderInvestigation,
  resetVoiceRuntime,
  sendStudentMessage,
  startSession,
  startVoiceCall,
} from "./index.js";

const checklist: ChecklistItem[] = [
  { id: "c1", category: "current complaint", finding: "pain radiates to the left arm" },
];

function recordValues(): NewMedicalRecord {
  return {
    source: "test",
    age: 58,
    sex: "male",
    chiefComplaint: "chest pain for two hours",
    historyOfPresentIllness: "Tight central chest pain spreading to the left arm.",
    preExistingConditions: ["hypertension"],
    medication: ["ramipril"],
    allergies: [],
    familyHistory: [],
    socialHistory: ["smokes"],
    diagnosis: "acute myocardial infarction",
    topics: ["acute chest pain", "cardiology"],
    complexity: "medium",
    expectedDurationMinutes: 12,
    hardLimitMinutes: 18,
    briefing: "A 58-year-old man presents with chest pain.",
    checklist,
    investigations: [
      { testId: "vitals", result: "BP 150/90 mmHg, HR 102/min.", abnormal: true, essential: true },
      { testId: "ecg", result: "ST elevation in II, III and aVF.", abnormal: true, essential: true },
      { testId: "troponin", result: "Markedly elevated.", abnormal: true, essential: true },
      { testId: "crp", result: "Mildly raised (14 mg/L).", abnormal: true, essential: false },
    ],
  };
}

function personaValues(): NewPersona {
  return {
    personalityTraits: ["calm"],
    baselineEmotion: "worried",
    talkativeness: "medium",
    healthLiteracy: "medium",
    speechStyle: "short answers",
    concerns: [],
  };
}

function seed(): void {
  db.insert(records)
    .values({ id: "record-1", contentHash: "hash-record-1", ...recordValues() })
    .run();
  db.insert(personas)
    .values({ id: "persona-1", contentHash: "hash-persona-1", ...personaValues() })
    .run();
}

function moveStart(sessionId: string, minutesAgo: number): void {
  db.update(sessions)
    .set({ startedAt: Date.now() - minutesAgo * 60_000 })
    .where(eq(sessions.id, sessionId))
    .run();
}

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let text = "";

  for await (const token of stream) {
    text += token;
  }

  return text;
}

beforeEach(() => {
  process.env.REALTIME_MOCK = "1";
  resetRealtime();
  resetRealtimeMock();
  resetVoiceRuntime();
  db.delete(sessionInvestigations).run();
  db.delete(utterances).run();
  db.delete(feedback).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
  seed();
});

afterEach(() => {
  resetVoiceRuntime();
  resetMockHandlers("runner");
  delete process.env.REALTIME_MOCK;
});

describe("ordering investigations", () => {
  it("returns stored results, fillers for unlisted tests, and adds the cost to the clock", async () => {
    const session = await startSession();

    const ecg = orderInvestigation(session.id, "ecg");
    expect(ecg.created).toBe(true);
    expect(ecg.investigation.result).toBe("ST elevation in II, III and aVF.");
    expect(ecg.investigation.costMinutes).toBe(findInvestigation("ecg")?.costMinutes);

    const sodium = orderInvestigation(session.id, "electrolytes").investigation;
    const test = findInvestigation("electrolytes");
    expect(test).toBeDefined();
    expect(sodium.result).toBe(fillerResult(test!, session.id));
    expect(["Normal.", "Slightly elevated.", "Slightly low."]).toContain(sodium.result);

    const xray = orderInvestigation(session.id, "xray-chest").investigation;
    expect(xray.result).toBe(findInvestigation("xray-chest")?.normalResult);

    const detail = getSessionDetail(session.id);
    expect(detail?.investigations.map((entry) => entry.testId)).toEqual([
      "ecg",
      "electrolytes",
      "xray-chest",
    ]);
    expect(detail?.session.penaltyMinutes).toBe(2 + 3 + 4);
  });

  it("does not charge a repeated order twice", async () => {
    const session = await startSession();

    const first = orderInvestigation(session.id, "troponin");
    const second = orderInvestigation(session.id, "troponin");

    expect(second.created).toBe(false);
    expect(second.investigation.id).toBe(first.investigation.id);
    expect(getSessionDetail(session.id)?.session.penaltyMinutes).toBe(4);
  });

  it("refuses a test that does not fit into the remaining time", async () => {
    const session = await startSession();
    // 18 min limit, 11 min real time: 7 min left, so an 8 min CT is refused.
    moveStart(session.id, 11);

    expect(() => orderInvestigation(session.id, "ct-head")).toThrow(SessionError);
    expect(orderInvestigation(session.id, "xray-chest").created).toBe(true);
    // 3 min left now: a 3 min lab would use up the rest and is refused too.
    expect(() => orderInvestigation(session.id, "crp")).toThrow(/does not fit/);
  });

  it("ends the session at the hard limit including penalties", async () => {
    const session = await startSession();
    moveStart(session.id, 9);
    orderInvestigation(session.id, "ct-head");
    // 9 min real + 8 min penalty = 17 min; one more minute reaches 18.
    moveStart(session.id, 10);

    const detail = getSessionDetail(session.id);
    expect(detail?.session.status).toBe("ended");
    expect(getSession(session.id)?.endReason).toBe("time_limit");
  });

  it("validates the test id and the session state over HTTP", async () => {
    const session = await startSession();

    const unknown = await app.request(`/api/sessions/${session.id}/investigations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ testId: "mri-everything" }),
    });
    expect(unknown.status).toBe(400);

    const created = await app.request(`/api/sessions/${session.id}/investigations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ testId: "vitals" }),
    });
    expect(created.status).toBe(201);

    const repeated = await app.request(`/api/sessions/${session.id}/investigations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ testId: "vitals" }),
    });
    expect(repeated.status).toBe(200);

    endSession(session.id, "student");

    const ended = await app.request(`/api/sessions/${session.id}/investigations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ testId: "ecg" }),
    });
    expect(ended.status).toBe(409);
  });

  it("never exposes unordered record investigations to the student", async () => {
    const session = await startSession();
    orderInvestigation(session.id, "vitals");

    const response = await app.request(`/api/sessions/${session.id}`);
    const body = JSON.stringify(await response.json());

    expect(body).toContain("BP 150/90");
    expect(body).not.toContain("ST elevation");
    expect(body).not.toContain("Markedly elevated");
  });

  it("gives the patient runner the ordered tests and their results", async () => {
    let prompt = "";
    registerMockHandler("runner", (messages: LlmMessage[]) => {
      prompt = messages[0]?.content ?? "";
      return "Okay.";
    });
    const session = await startSession();
    orderInvestigation(session.id, "ecg");

    await collect(sendStudentMessage(session.id, "We did an ECG. How do you feel?"));

    expect(prompt).toContain("Examinations and tests done so far");
    expect(prompt).toContain("12-lead ECG: ST elevation in II, III and aVF.");
  });

  it("updates the voice instructions and keeps the hard limit timer", async () => {
    const session = await startSession({ mode: "voice" });
    await startVoiceCall(session.id, "v=0\r\n");
    const callId = getMockCalls()[0]?.callId;

    orderInvestigation(session.id, "troponin");

    const updates = getMockInstructionUpdates();
    expect(updates).toHaveLength(1);
    expect(updates[0]?.callId).toBe(callId);
    expect(updates[0]?.instructions).toContain("High-sensitivity troponin: Markedly elevated.");
    expect(updates[0]?.instructions).not.toContain("acute myocardial infarction");
  });
});

describe("investigation feedback", () => {
  it("lists missed essential tests, judges ordered ones and charges the penalty", async () => {
    const session = await startSession();
    await collect(sendStudentMessage(session.id, "Where exactly is the pain?"));
    orderInvestigation(session.id, "ecg");
    orderInvestigation(session.id, "crp");
    orderInvestigation(session.id, "thyroid");
    endSession(session.id, "student");

    const value = await evaluateSession(session.id);
    const result = value.investigations;
    expect(result).toBeDefined();

    const verdicts = Object.fromEntries(
      result!.ordered.map((entry) => [entry.testId, entry.verdict]),
    );
    expect(verdicts.ecg).toBe("essential");
    expect(verdicts.crp).toBe("abnormal");
    expect(verdicts.thyroid).toBe("unnecessary");

    expect(result!.missed.map((entry) => entry.testId).sort()).toEqual(["troponin", "vitals"]);
    expect(result!.penaltyMinutes).toBe(2 + 3 + 4);
    expect(result!.unnecessaryMinutes).toBe(4);
    // The scored duration is the session clock, including the penalties.
    expect(value.durationMs).toBeGreaterThanOrEqual(9 * 60_000);
  });
});
