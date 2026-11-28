import type {
  ChecklistItem,
  NewMedicalRecord,
  NewPersona,
  PatientDemeanour,
  Sex,
} from "@app/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../app.js";
import { db } from "../db/client.js";
import { registerMockHandler } from "../llm/index.js";
import {
  registerDecisionMockHandler,
  resetDecider,
  resetDecisionMockHandlers,
} from "../decision/index.js";
import { feedback, personas, records, sessions, utterances } from "../db/schema.js";
import { SessionError } from "./errors.js";
import {
  endSession,
  getSession,
  getSessionDetail,
  sendStudentMessage,
  startSession,
  type StudentTurnEvent,
} from "./index.js";

const checklist: ChecklistItem[] = [
  { id: "c1", category: "current complaint", finding: "pain radiates to the left arm" },
  { id: "c2", category: "medication", finding: "takes metoprolol daily" },
  { id: "c3", category: "allergies", finding: "allergic to penicillin" },
];

function recordValues(sex: Sex = "female"): NewMedicalRecord {
  return {
    source: "test",
    age: 54,
    sex,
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
    personalityTraits: ["anxious"],
    baselineEmotion: "worried",
    talkativeness: "medium",
    healthLiteracy: "low",
    speechStyle: "short answers",
    concerns: ["fear of a heart attack"],
  };
}

function seed(recordId = "record-1", personaId = "persona-1", sex: Sex = "female"): void {
  db.insert(records)
    .values({ id: recordId, contentHash: `hash-${recordId}`, ...recordValues(sex) })
    .run();
  db.insert(personas)
    .values({ id: personaId, contentHash: `hash-${personaId}`, ...personaValues() })
    .run();
}

async function collect(stream: AsyncIterable<StudentTurnEvent>): Promise<string> {
  let text = "";

  for await (const event of stream) {
    if (event.type === "token") {
      text += event.token;
    }
  }

  return text;
}

async function collectTurn(
  stream: AsyncIterable<StudentTurnEvent>,
): Promise<{ reply: string; moods: PatientDemeanour[] }> {
  let reply = "";
  const moods: PatientDemeanour[] = [];

  for await (const event of stream) {
    if (event.type === "token") {
      reply += event.token;
    } else {
      moods.push(event.mood);
    }
  }

  return { reply, moods };
}

beforeEach(() => {
  db.delete(utterances).run();
  db.delete(feedback).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
});

describe("startSession", () => {
  it("generates per-session details and persists the session", async () => {
    seed();

    const session = await startSession({ mode: "text" });

    expect(session.id).toBeTruthy();
    expect(session.patientName.length).toBeGreaterThan(0);
    expect(session.voice).toBe("female-middle");
    expect(session.hardLimitMinutes).toBe(18);
    expect(session.startedAt).toBeGreaterThan(0);
    expect(session.endedAt).toBeNull();
    expect(session.status).toBe("active");
    expect(session.concernsAttachment.toLowerCase()).toContain("heart attack");
    expect(getSession(session.id)?.id).toBe(session.id);
  });

  it("matches the patient name and voice to the record sex and age", async () => {
    seed("record-2", "persona-2", "male");

    const session = await startSession({ mode: "text" });

    expect(session.voice).toBe("male-middle");
    expect(session.patientName).not.toBe("");
  });

  it("fails with a clear error when every pair has been played", async () => {
    seed();
    await startSession({ mode: "text" });

    const error = await startSession({ mode: "text" }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SessionError);
    expect((error as SessionError).code).toBe("no_pair");
    expect((error as SessionError).status).toBe(409);
  });

  it("replaces the earlier session of a played pair when TEST=1", async () => {
    const previous = process.env.TEST;
    process.env.TEST = "1";

    try {
      seed();
      const first = await startSession({ mode: "text" });
      await endSession(first.id);
      const second = await startSession({ mode: "text" });

      expect(second.recordId).toBe(first.recordId);
      expect(getSession(first.id)).toBeUndefined();
      expect(db.select().from(sessions).all()).toHaveLength(1);
    } finally {
      if (previous === undefined) {
        delete process.env.TEST;
      } else {
        process.env.TEST = previous;
      }
    }
  });
});

describe("session view", () => {
  it("never leaks the diagnosis or the checklist", async () => {
    seed();
    const session = await startSession({ mode: "text" });

    const detail = getSessionDetail(session.id);
    const serialized = JSON.stringify(detail);

    expect(detail?.session).not.toHaveProperty("diagnosis");
    expect(detail?.session).not.toHaveProperty("checklist");
    expect(serialized).not.toContain("acute myocardial infarction");
    expect(serialized).not.toContain("pain radiates to the left arm");
    expect(detail?.session.briefing).toBe(recordValues().briefing);
  });
});

describe("sendStudentMessage", () => {
  it("streams the patient reply and persists both utterances with timings", async () => {
    seed();
    const session = await startSession({ mode: "text" });

    const tokens = await collect(sendStudentMessage(session.id, "Hello, doctor."));
    const detail = getSessionDetail(session.id);

    expect(tokens.toLowerCase()).toContain("chest pain");
    expect(detail?.utterances).toHaveLength(2);
    expect(detail?.utterances[0]?.speaker).toBe("student");
    expect(detail?.utterances[0]?.text).toBe("Hello, doctor.");
    expect(detail?.utterances[1]?.speaker).toBe("patient");
    expect(detail?.utterances[1]?.text).toBe(tokens.trim());

    for (const utterance of detail?.utterances ?? []) {
      expect(utterance.startMs).toBeGreaterThanOrEqual(0);
      expect(utterance.endMs).toBeGreaterThanOrEqual(utterance.startMs);
    }
  });

  it("answers a medication question with the record medication", async () => {
    seed();
    const session = await startSession({ mode: "text" });

    const reply = await collect(sendStudentMessage(session.id, "What medication do you take?"));

    expect(reply.toLowerCase()).toContain("metoprolol");
  });

  it("ends the session when the hard time limit has passed", async () => {
    seed();
    const session = await startSession({ mode: "text" });
    db.update(sessions)
      .set({ startedAt: Date.now() - (session.hardLimitMinutes + 1) * 60_000 })
      .where(eq(sessions.id, session.id))
      .run();

    const error = await collect(sendStudentMessage(session.id, "One more question?")).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SessionError);
    expect((error as SessionError).code).toBe("time_limit");

    const ended = getSession(session.id);

    expect(ended?.status).toBe("ended");
    expect(ended?.endReason).toBe("time_limit");
    expect(ended?.endedAt).not.toBeNull();
  });

  it("rejects messages after the session was ended", async () => {
    seed();
    const session = await startSession({ mode: "text" });
    endSession(session.id, "student");

    const error = await collect(sendStudentMessage(session.id, "Hello?")).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SessionError);
    expect((error as SessionError).code).toBe("ended");
  });

  it("reacts to bad news with a mood event and persists the mood", async () => {    seed();
    delete process.env.DECISION_MOCK;
    resetDecider();
    const unregister = registerMockHandler("mood", () => ({
      mood: "scared",
      confidence: 0.95,
    }));

    try {
      const session = await startSession({ mode: "text" });
      const { moods } = await collectTurn(
        sendStudentMessage(session.id, "I am afraid you are going to have a heart attack."),
      );

      expect(moods).toContain("scared");
      expect(getSession(session.id)?.mood).toBe("scared");
      expect(getSessionDetail(session.id)?.session.demeanour).toBe("scared");
    } finally {
      unregister();
    }
  });

  it("keeps the newer mood when an older assessment resolves last", async () => {
    seed();
    process.env.DECISION_MOCK = "1";
    delete process.env.TYPESAFE_API_KEY;
    resetDecider();

    const unregisterDecision = registerDecisionMockHandler((state) => {
      const record = state as {
        role?: string;
        conversation?: Array<{ speaker?: string; text?: string }>;
      };

      if (record.role !== "mood") {
        return undefined;
      }

      const last = record.conversation?.[record.conversation.length - 1];

      // Force the first turn down the slow LLM fallback.
      if (last?.text === "slow news") {
        throw new Error("force the slow fallback");
      }

      return {
        mood: {
          type: "choice",
          choice: "angry",
          probabilities: {
            neutral: 0.02,
            worried: 0.02,
            scared: 0.02,
            inPain: 0.02,
            relieved: 0.02,
            angry: 0.9,
          },
          confidence: 0.9,
        },
      };
    });
    const unregisterLlm = registerMockHandler("mood", async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { mood: "scared", confidence: 0.9 };
    });

    try {
      const session = await startSession({ mode: "text" });
      const [older, newer] = await Promise.all([
        collectTurn(sendStudentMessage(session.id, "slow news")),
        collectTurn(sendStudentMessage(session.id, "rude news")),
      ]);

      // The older assessment finished last but must not overwrite the newer one.
      expect(getSession(session.id)?.mood).toBe("angry");
      expect(newer.moods).toContain("angry");
      expect(older.moods).toEqual([]);
    } finally {
      unregisterDecision();
      unregisterLlm();
      resetDecisionMockHandlers();
      delete process.env.DECISION_MOCK;
      delete process.env.TYPESAFE_API_KEY;
      resetDecider();
    }
  });
});

describe("getSessionDetail", () => {
  it("auto-ends an expired session on read", async () => {
    seed();
    const session = await startSession({ mode: "text" });
    db.update(sessions)
      .set({ startedAt: Date.now() - (session.hardLimitMinutes + 1) * 60_000 })
      .where(eq(sessions.id, session.id))
      .run();

    const detail = getSessionDetail(session.id);
    const ended = getSession(session.id);

    expect(detail?.session.status).toBe("ended");
    expect(detail?.session.endedAt).not.toBeNull();
    expect(ended?.endReason).toBe("time_limit");
  });

  it("omits dev info unless DEV_MODE=1", async () => {
    seed();
    const session = await startSession({ mode: "text" });

    expect(getSessionDetail(session.id)).not.toHaveProperty("dev");

    process.env.DEV_MODE = "1";
    try {
      const detail = getSessionDetail(session.id);
      const stored = getSession(session.id);

      expect(detail?.dev?.persona.id).toBe(stored?.personaId);
      expect(detail?.dev?.record.id).toBe(stored?.recordId);
      expect(detail?.dev?.record.diagnosis).toBeTruthy();
      expect(detail?.dev?.concernsAttachment).toBe(stored?.concernsAttachment);
      expect(detail?.session).not.toHaveProperty("diagnosis");
    } finally {
      delete process.env.DEV_MODE;
    }
  });
});

describe("GET /api/sessions/:id/reveal", () => {
  it("is a 409 while the session is active and reveals case and persona after it ends", async () => {
    seed();
    const session = await startSession({ mode: "text" });

    const early = await app.request(`/api/sessions/${session.id}/reveal`);
    expect(early.status).toBe(409);
    expect(JSON.stringify(await early.json())).not.toContain("diagnosis");

    endSession(session.id, "student");

    const response = await app.request(`/api/sessions/${session.id}/reveal`);
    const body = (await response.json()) as {
      record: Record<string, unknown>;
      persona: { id: string };
      concernsAttachment: string;
    };
    const stored = getSession(session.id);

    expect(response.status).toBe(200);
    expect(body.record.id).toBe(stored?.recordId);
    expect(body.record.diagnosis).toBeTruthy();
    expect(body.record).not.toHaveProperty("checklist");
    expect(body.persona.id).toBe(stored?.personaId);
    expect(body.concernsAttachment).toBe(stored?.concernsAttachment);
    // The session detail itself stays free of the diagnosis.
    expect(JSON.stringify(getSessionDetail(session.id))).not.toContain('"diagnosis"');
  });

  it("is a 404 for an unknown session", async () => {
    expect((await app.request("/api/sessions/missing/reveal")).status).toBe(404);
  });
});

describe("endSession", () => {
  it("stores the suspected diagnosis and is idempotent", async () => {
    seed();
    const session = await startSession({ mode: "text" });

    const first = endSession(session.id, "student", "heart attack");
    const second = endSession(session.id, "student", "heart attack");

    expect(first.status).toBe("ended");
    expect(first.endReason).toBe("student");
    expect(first.suspectedDiagnosis).toBe("heart attack");
    expect(second.endedAt).toBe(first.endedAt);
  });

  it("marks an explicit end after the hard limit as a time-limit end", async () => {
    seed();
    const session = await startSession({ mode: "text" });
    db.update(sessions)
      .set({ startedAt: Date.now() - (session.hardLimitMinutes + 1) * 60_000 })
      .where(eq(sessions.id, session.id))
      .run();

    const ended = endSession(session.id, "student");

    expect(ended.endReason).toBe("time_limit");
  });
});

describe("session routes", () => {
  it("starts a session and streams SSE token and done events", async () => {
    seed();

    const startResponse = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "text" }),
    });
    expect(startResponse.status).toBe(201);
    const view = (await startResponse.json()) as { id: string };

    const messageResponse = await app.request(`/api/sessions/${view.id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "What medication do you take?" }),
    });
    expect(messageResponse.status).toBe(200);
    const body = await messageResponse.text();

    expect(body).toContain("event: token");
    expect(body.toLowerCase()).toContain("metoprolol");
    expect(body).toContain("event: done");
  });

  it("streams a mood event before done and persists the new demeanour", async () => {
    seed();
    delete process.env.DECISION_MOCK;
    resetDecider();
    const unregister = registerMockHandler("mood", () => ({
      mood: "scared",
      confidence: 0.93,
    }));

    try {
      const startResponse = await app.request("/api/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "text" }),
      });
      expect(startResponse.status).toBe(201);
      const view = (await startResponse.json()) as { id: string; demeanour?: string };
      expect(view.demeanour).toBe("worried");

      const messageResponse = await app.request(`/api/sessions/${view.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "You are going to have a heart attack." }),
      });
      expect(messageResponse.status).toBe(200);
      const body = await messageResponse.text();

      const moodAt = body.indexOf("event: mood");
      const doneAt = body.indexOf("event: done");
      expect(moodAt).toBeGreaterThanOrEqual(0);
      expect(doneAt).toBeGreaterThan(moodAt);
      expect(body).toContain('"mood":"scared"');
      expect(getSessionDetail(view.id)?.session.demeanour).toBe("scared");
    } finally {
      unregister();
    }
  });

  it("returns 409 when no unused pair is available", async () => {
    seed();

    const first = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "text" }),
    });
    expect(first.status).toBe(201);

    const second = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "text" }),
    });

    expect(second.status).toBe(409);
  });
});
